import { eq } from "drizzle-orm";
import { companies, type Db } from "@paperclipai/db";
import { consolidateEpisodes } from "./grok-learning.js";
import { logger } from "../middleware/logger.js";

/**
 * Grok learning consolidation worker.
 *
 * Runs the batched consolidation pass (the design the user approved: batched,
 * not per-run) across every company with pending episodes. Self-scheduling:
 * the server startup wires one setInterval; each tick is guarded by an
 * in-flight flag so overlapping ticks cannot double-process, and per-company
 * failures are logged and skipped, never fatal to the worker.
 */

const CONSOLIDATION_INTERVAL_MS = 10 * 60 * 1000; // every 10 minutes
const PER_COMPANY_BATCH = 50;

let running = false;
let timer: NodeJS.Timeout | null = null;

export async function runGrokConsolidationTick(db: Db): Promise<number> {
  const companyRows = await db
    .select({ id: companies.id })
    .from(companies)
    .where(eq(companies.status, "active"));
  let total = 0;
  for (const company of companyRows) {
    try {
      total += await consolidateEpisodes(db, company.id, PER_COMPANY_BATCH);
    } catch (err) {
      logger.warn({ err, companyId: company.id }, "Grok learning: consolidation failed for company");
    }
  }
  return total;
}

export function startGrokConsolidationWorker(db: Db): void {
  if (timer) return; // idempotent start
  timer = setInterval(() => {
    if (running) return;
    running = true;
    void runGrokConsolidationTick(db)
      .then((processed) => {
        if (processed > 0) {
          logger.info({ processed }, "Grok learning: consolidation pass complete");
        }
      })
      .catch((err) => {
        logger.warn({ err }, "Grok learning: consolidation tick failed");
      })
      .finally(() => {
        running = false;
      });
  }, CONSOLIDATION_INTERVAL_MS);
  // Never keep the process alive just for learning.
  timer.unref?.();
}

export function stopGrokConsolidationWorker(): void {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
  running = false;
}
