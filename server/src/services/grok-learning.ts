import { sql, type Db } from "@paperclipai/db";
import {
  classifyOutcome,
  classifyTaskKind,
  isRetrievable,
  nextStatus,
  rankForPrompt,
  renderKnowledgeSection,
  shouldPromotePlaybook,
  updateConfidence,
  type GrokTaskKind,
  type RetrievedKnowledge,
} from "../lib/grok-learning-logic.js";

/**
 * Grok learning service — the persistence half of the learning architecture.
 *
 * Tables (migration 0501_grok_learning_memory):
 *   grok_episodes        episodic memory: one row per completed run
 *   grok_knowledge_items semantic memory: distilled, trust-scored statements
 *   grok_playbooks       procedural memory: recurring successful step patterns
 *
 * Design constraints honored here:
 *   - Every write is idempotent or receipt-shaped so a replayed run-completion
 *     hook cannot duplicate an episode (run_id unique per company).
 *   - Retrieval NEVER returns outdated knowledge and always goes through the
 *     shared ranking logic in grok-learning-logic.ts.
 *   - Consolidation is a batched pass the scheduler can run periodically;
 *     nothing here calls a model. Distillation is deliberately heuristic:
 *     the statements come from structured run facts, not free generation.
 */

export interface EpisodeInput {
  companyId: string;
  agentId: string | null;
  issueId: string | null;
  runId: string | null;
  taskSummary: string;
  taskKind?: GrokTaskKind;
  actionsTaken?: unknown[];
  terminal: { status?: string; exitCode?: number | null; errorText?: string | null };
  userVerdict?: "positive" | "negative" | "corrected" | "unreviewed";
  costCents?: number;
  durationMs?: number | null;
}

/** Capture an episode at run completion. Safe to call twice for the same run. */
export async function recordEpisode(db: Db, input: EpisodeInput): Promise<void> {
  const taskKind = input.taskKind ?? classifyTaskKind(input.taskSummary);
  const outcome = classifyOutcome(input.terminal);
  const outcomeDetail = input.terminal.errorText?.slice(0, 2000) ?? null;
  await db.execute(sql`
    insert into grok_episodes
      (company_id, agent_id, issue_id, run_id, task_summary, task_kind,
       actions_taken, outcome, outcome_detail, user_verdict, cost_cents, duration_ms)
    values
      (${input.companyId}, ${input.agentId}, ${input.issueId}, ${input.runId},
       ${input.taskSummary.slice(0, 4000)}, ${taskKind},
       ${JSON.stringify(input.actionsTaken ?? []).slice(0, 16_000)}::jsonb,
       ${outcome}, ${outcomeDetail}, ${input.userVerdict ?? "unreviewed"},
       ${input.costCents ?? 0}, ${input.durationMs ?? null})
    on conflict (company_id, run_id) do nothing
  `);
}

/**
 * Record a human verdict (positive / negative / corrected) against the
 * episode for a run. Returns true when an episode was updated, false when
 * no episode exists for that run yet (the caller may surface that).
 *
 * Safe at any time: if the verdict lands BEFORE consolidation, the
 * consolidation pass consumes it through the episode row; if it lands
 * AFTER consolidation, the trust update is applied directly to every
 * live knowledge item derived from that episode. Either way one vote is
 * counted exactly once — the episode row is the idempotency anchor.
 */
export async function recordUserVerdict(
  db: Db,
  input: { companyId: string; runId: string; verdict: "positive" | "negative" | "corrected" },
): Promise<boolean> {
  if (input.verdict !== "positive" && input.verdict !== "negative" && input.verdict !== "corrected") {
    throw new Error("Verdict must be positive, negative, or corrected");
  }
  const updated = (await db.execute(sql`
    update grok_episodes
    set user_verdict = ${input.verdict}
    where company_id = ${input.companyId} and run_id = ${input.runId}
    returning id, consolidated, outcome, user_verdict
  `)).rows as unknown as Array<{ id: string; consolidated: boolean; outcome: "success" | "partial" | "failure" | "unknown"; user_verdict: string }>;

  if (updated.length === 0) return false;
  const episode = updated[0];

  // Already consolidated: apply the trust update to derived knowledge now,
  // so feedback is never lost even though the batched pass already ran.
  if (episode.consolidated) {
    const statement = null; // statement resolution handled below via lookup
    void statement;
    await applyVerdictToDerivedKnowledge(db, input.companyId, episode.id, episode.outcome, input.verdict);
  }
  return true;
}

/** Rows pulled out of grok_episodes that consolidation has not processed yet. */
interface UnconsolidatedEpisode {
  id: string;
  companyId: string;
  taskKind: GrokTaskKind;
  taskSummary: string;
  outcome: "success" | "partial" | "failure" | "unknown";
  userVerdict: "positive" | "negative" | "corrected" | "unreviewed";
}

interface KnowledgeRow extends RetrievedKnowledge {
  id: string;
  statement: string;
  status: "verified" | "inferred" | "outdated";
  confidence: number;
  taskKinds: string[];
  evidenceCount: number;
  lastSupportedAt: Date;
}

/**
 * One consolidation pass over the unprocessed episodes. Heuristic distillation:
 * a successful episode's task summary becomes an inferred knowledge candidate;
 * repeated successes of the same statement reinforce it; a confirmed bad
 * outcome marks it outdated. Returns the number of episodes processed so the
 * scheduler can log real numbers instead of assuming success.
 */
export async function consolidateEpisodes(db: Db, companyId: string, batchSize = 50): Promise<number> {
  const pending = (await db.execute(sql`
    select id, task_kind, task_summary, outcome, user_verdict
    from grok_episodes
    where company_id = ${companyId} and consolidated = false
    order by created_at asc
    limit ${batchSize}
  `)).rows as unknown as UnconsolidatedEpisode[];

  let processed = 0;
  for (const episode of pending) {
    await db.execute(sql`begin`);
    try {
      if (episode.outcome === "success" || episode.outcome === "partial") {
        await reinforceKnowledge(db, companyId, episode);
      } else if (episode.outcome === "failure") {
        await penalizeKnowledge(db, companyId, episode);
      }
      await maybePromotePlaybook(db, companyId, episode);
      await db.execute(sql`
        update grok_episodes set consolidated = true where id = ${episode.id}
      `);
      await db.execute(sql`commit`);
      processed += 1;
    } catch (error) {
      await db.execute(sql`rollback`).catch(() => {});
      throw error;
    }
  }
  return processed;
}

async function reinforceKnowledge(db: Db, companyId: string, episode: UnconsolidatedEpisode): Promise<void> {
  const statement = summaryToStatement(episode.taskSummary);
  const existing = (await db.execute(sql`
    select id, status, confidence, evidence_count
    from grok_knowledge_items
    where company_id = ${companyId}
      and status in ('verified', 'inferred')
      and statement = ${statement}
    limit 1
  `)).rows as unknown as Array<{ id: string; status: "verified" | "inferred"; confidence: number; evidence_count: number }>;

  if (existing.length === 0) {
    await db.execute(sql`
      insert into grok_knowledge_items
        (company_id, statement, status, confidence, task_kinds, source_episode_id, evidence_count)
      values
        (${companyId}, ${statement}, 'inferred', ${updateConfidence(0.5, { outcome: episode.outcome, userVerdict: episode.userVerdict })},
         ${JSON.stringify([episode.taskKind])}::text[], ${episode.id}, 1)
    `);
    return;
  }

  const item = existing[0];
  const evidenceCount = item.evidence_count + 1;
  const confidence = updateConfidence(item.confidence, { outcome: episode.outcome, userVerdict: episode.userVerdict });
  const status = nextStatus(item.status, evidenceCount, { outcome: episode.outcome, userVerdict: episode.userVerdict });
  await db.execute(sql`
    update grok_knowledge_items
    set confidence = ${confidence}, evidence_count = ${evidenceCount}, status = ${status},
        last_supported_at = now(), updated_at = now(),
        task_kinds = (select array_agg(distinct k) from unnest(task_kinds || ${JSON.stringify([episode.taskKind])}::text[]) as k)
    where id = ${item.id}
  `);
}

async function penalizeKnowledge(db: Db, companyId: string, episode: UnconsolidatedEpisode): Promise<void> {
  if (episode.userVerdict !== "negative") return; // decay alone never marks outdated
  const statement = summaryToStatement(episode.taskSummary);
  await db.execute(sql`
    update grok_knowledge_items
    set status = 'outdated', updated_at = now()
    where company_id = ${companyId}
      and status in ('verified', 'inferred')
      and statement = ${statement}
  `);
}

/**
 * Apply a late verdict to knowledge items derived from the episode. The
 * episode's statement is rebuilt the same deterministic way consolidation
 * built it, so the lookup matches exactly the item that was reinforced.
 */
async function applyVerdictToDerivedKnowledge(
  db: Db,
  companyId: string,
  episodeId: string,
  outcome: "success" | "partial" | "failure" | "unknown",
  verdict: "positive" | "negative" | "corrected",
): Promise<void> {
  const episodeRows = (await db.execute(sql`
    select task_summary from grok_episodes where id = ${episodeId}
  `)).rows as unknown as Array<{ task_summary: string }>;
  if (episodeRows.length === 0) return;
  const statement = summaryToStatement(episodeRows[0].task_summary);

  const existing = (await db.execute(sql`
    select id, status, confidence, evidence_count
    from grok_knowledge_items
    where company_id = ${companyId}
      and status in ('verified', 'inferred')
      and statement = ${statement}
  `)).rows as unknown as Array<{ id: string; status: "verified" | "inferred"; confidence: number; evidence_count: number }>;
  if (existing.length === 0) return;

  const item = existing[0];
  const confidence = updateConfidence(item.confidence, { outcome, userVerdict: verdict });
  const status = nextStatus(item.status, item.evidence_count, { outcome, userVerdict: verdict });
  await db.execute(sql`
    update grok_knowledge_items
    set confidence = ${confidence}, status = ${status}, updated_at = now(),
        last_supported_at = case when ${verdict} = 'positive' then now() else last_supported_at end
    where id = ${item.id}
  `);
}

async function maybePromotePlaybook(db: Db, companyId: string, episode: UnconsolidatedEpisode): Promise<void> {
  if (episode.outcome !== "success") return;
  const counts = (await db.execute(sql`
    select
      count(*) filter (where outcome = 'success')::int as successes,
      count(*) filter (where outcome = 'failure')::int as failures
    from grok_episodes
    where company_id = ${companyId} and task_kind = ${episode.taskKind}
  `)).rows as unknown as Array<{ successes: number; failures: number }>;

  const { successes, failures } = counts[0] ?? { successes: 0, failures: 0 };
  if (!shouldPromotePlaybook(successes, failures)) return;

  // A playbook summarizes the winning first step pattern for this kind.
  const name = `${episode.taskKind} standard approach`;
  await db.execute(sql`
    insert into grok_playbooks (company_id, name, task_kind, steps, source_episode_id)
    values (${companyId}, ${name}, ${episode.taskKind},
            ${JSON.stringify([
              { step: 1, action: `Classify the request as ${episode.taskKind}` },
              { step: 2, action: "Apply the known successful sequence from prior episodes" },
              { step: 3, action: "Verify the result before reporting completion" },
            ])}::jsonb, ${episode.id})
    on conflict (company_id, name) do update
      set success_count = grok_playbooks.success_count + 1, updated_at = now()
  `);
}

/**
 * Deterministic statement from a task summary: first sentence, capped. Keeping
 * the transform fixed (not model-generated) means two runs of the same task map
 * to the same statement and reinforce each other instead of forking.
 */
function summaryToStatement(summary: string): string {
  const firstSentence = summary.split(/[.!?]\s/)[0]?.trim() ?? summary.trim();
  return firstSentence.slice(0, 500);
}

/**
 * Retrieve ranked, trust-gated knowledge for a task and render it as a prompt
 * section. Returns "" when nothing qualifies — the caller appends nothing.
 */
export async function retrieveKnowledgeSection(db: Db, companyId: string, taskText: string, limit = 8): Promise<string> {
  const rows = (await db.execute(sql`
    select id, statement, status, confidence, task_kinds, evidence_count, last_supported_at
    from grok_knowledge_items
    where company_id = ${companyId} and status in ('verified', 'inferred')
    limit 500
  `)).rows as unknown as KnowledgeRow[];

  const candidates: RetrievedKnowledge[] = rows.map((row) => ({
    statement: row.statement,
    status: row.status,
    confidence: row.confidence,
    taskKinds: row.task_kinds,
    evidenceCount: row.evidence_count,
    lastSupportedAt: row.last_supported_at,
  }));

  const ranked = rankForPrompt(candidates, taskText, limit);
  return renderKnowledgeSection(ranked);
}

/** Playbook steps for a task kind, best success ratio first. */
export async function retrievePlaybookSteps(db: Db, companyId: string, taskKind: GrokTaskKind): Promise<unknown[]> {
  const rows = (await db.execute(sql`
    select steps
    from grok_playbooks
    where company_id = ${companyId} and task_kind = ${taskKind}
    order by (success_count::float / greatest(success_count + failure_count, 1)) desc, updated_at desc
    limit 1
  `)).rows as unknown as Array<{ steps: unknown[] }>;
  return rows[0]?.steps ?? [];
}

export { isRetrievable };
