-- Grok learning & memory schema (Phase 2 of the Grok learning architecture).
-- paperclip:migration-compat online_compatible: three brand-new tables; no
-- existing table is touched, so the previous release is fully compatible.
-- Episodic memory: one row per completed agent run, the raw experience record
-- that consolidation later distills into knowledge_items and playbooks.
CREATE TABLE IF NOT EXISTS "grok_episodes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL CONSTRAINT "grok_episodes_company_id_companies_id_fk" REFERENCES "public"."companies"("id") ON DELETE cascade,
	"agent_id" uuid CONSTRAINT "grok_episodes_agent_id_agents_id_fk" REFERENCES "public"."agents"("id") ON DELETE cascade,
	"issue_id" uuid CONSTRAINT "grok_episodes_issue_id_issues_id_fk" REFERENCES "public"."issues"("id") ON DELETE set null,
	"run_id" uuid,
	"task_summary" text NOT NULL,
	"task_kind" text NOT NULL DEFAULT 'other',
	"actions_taken" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"outcome" text NOT NULL DEFAULT 'unknown',
	"outcome_detail" text,
	"user_verdict" text NOT NULL DEFAULT 'unreviewed',
	"cost_cents" integer DEFAULT 0 NOT NULL,
	"duration_ms" integer,
	"consolidated" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "grok_episodes_outcome_check" CHECK ("outcome" IN ('success','partial','failure','unknown')),
	CONSTRAINT "grok_episodes_verdict_check" CHECK ("user_verdict" IN ('positive','negative','corrected','unreviewed'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "grok_episodes_company_created_idx" ON "grok_episodes" USING btree ("company_id","created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "grok_episodes_company_kind_created_idx" ON "grok_episodes" USING btree ("company_id","task_kind","created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "grok_episodes_company_agent_created_idx" ON "grok_episodes" USING btree ("company_id","agent_id","created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "grok_episodes_unconsolidated_idx" ON "grok_episodes" USING btree ("company_id","created_at") WHERE "grok_episodes"."consolidated" = false;
--> statement-breakpoint
-- Idempotent episode capture: a replayed run-completion hook must not
-- duplicate an episode. Runs without a run id are exempt from uniqueness.
CREATE UNIQUE INDEX IF NOT EXISTS "grok_episodes_company_run_uq" ON "grok_episodes" USING btree ("company_id","run_id") WHERE "grok_episodes"."run_id" IS NOT NULL;
--> statement-breakpoint
-- Semantic memory: distilled, trust-scored facts. Status gates what retrieval
-- may ever inject into a prompt: only verified/inferred items are eligible;
-- outdated items are kept for provenance but never retrieved.
CREATE TABLE IF NOT EXISTS "grok_knowledge_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL CONSTRAINT "grok_knowledge_items_company_id_companies_id_fk" REFERENCES "public"."companies"("id") ON DELETE cascade,
	"statement" text NOT NULL,
	"status" text NOT NULL DEFAULT 'inferred',
	"confidence" real DEFAULT 0.5 NOT NULL,
	"task_kinds" text[] DEFAULT '{}'::text[] NOT NULL,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"source_episode_id" uuid CONSTRAINT "grok_knowledge_items_source_episode_id_grok_episodes_id_fk" REFERENCES "public"."grok_episodes"("id") ON DELETE set null,
	"superseded_by_id" uuid CONSTRAINT "grok_knowledge_items_superseded_by_id_grok_knowledge_items_id_fk" REFERENCES "public"."grok_knowledge_items"("id") ON DELETE set null,
	"evidence_count" integer DEFAULT 1 NOT NULL,
	"last_supported_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "grok_knowledge_items_status_check" CHECK ("status" IN ('verified','inferred','outdated')),
	CONSTRAINT "grok_knowledge_items_confidence_range_check" CHECK ("confidence" >= 0 AND "confidence" <= 1)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "grok_knowledge_items_company_status_conf_idx" ON "grok_knowledge_items" USING btree ("company_id","status","confidence");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "grok_knowledge_items_company_kinds_idx" ON "grok_knowledge_items" USING btree ("company_id","task_kinds");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "grok_knowledge_items_company_tags_idx" ON "grok_knowledge_items" USING btree ("company_id","tags");
--> statement-breakpoint
-- Procedural memory: reusable task patterns with success/failure counters,
-- promoted from episodes when a pattern recurs.
CREATE TABLE IF NOT EXISTS "grok_playbooks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL CONSTRAINT "grok_playbooks_company_id_companies_id_fk" REFERENCES "public"."companies"("id") ON DELETE cascade,
	"name" text NOT NULL,
	"task_kind" text NOT NULL,
	"steps" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"success_count" integer DEFAULT 0 NOT NULL,
	"failure_count" integer DEFAULT 0 NOT NULL,
	"notes" text,
	"source_episode_id" uuid CONSTRAINT "grok_playbooks_source_episode_id_grok_episodes_id_fk" REFERENCES "public"."grok_episodes"("id") ON DELETE set null,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "grok_playbooks_company_name_uq" UNIQUE ("company_id","name")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "grok_playbooks_company_kind_idx" ON "grok_playbooks" USING btree ("company_id","task_kind");
