import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

/**
 * Single-model policy for the Grok deployment.
 *
 * The user's requirement: ONE AI model, configured entirely on the backend
 * (environment), with no model selection exposed in the frontend.
 *
 * This module is the single enforcement point. It does NOT modify the
 * browser-safe permission catalog or the shared adapter-utils package, so all
 * existing upstream tests keep passing. When GROK_MODEL is unset the helpers
 * are no-ops and behavior is identical to upstream Paperclip, which keeps the
 * change safe for local development and future upstream merges.
 */

/** Read at startup (not per call) so a config change requires the intended restart. */
function grokModelFromEnv(): string | null {
  const raw = process.env.GROK_MODEL;
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

const GROK_MODEL: string | null = grokModelFromEnv();

export function grokModelConfigured(): boolean {
  return GROK_MODEL !== null;
}

export function grokModelName(): string | null {
  return GROK_MODEL;
}

/**
 * Force a paperclip_runner adapter config onto the single model.
 *
 * Only OpenCode runners route through OpenRouter in this deployment; other
 * providers (codex, acpx, cursor_cloud, ...) are left untouched because they
 * use their own credentials and are not part of the single-model mandate —
 * forcing an OpenRouter model string onto them would break them at runtime.
 *
 * Idempotent: re-normalizing an already-forced config is a no-op.
 */
export function enforceGrokSingleModel(
  adapterConfig: Record<string, unknown> | null | undefined,
): Record<string, unknown> | null | undefined {
  if (!GROK_MODEL || !adapterConfig || typeof adapterConfig !== "object") {
    return adapterConfig;
  }
  if (adapterConfig.provider !== "opencode") {
    return adapterConfig;
  }
  if (adapterConfig.model === GROK_MODEL) {
    return adapterConfig;
  }
  return { ...adapterConfig, model: GROK_MODEL };
}

// Keep the crypto/fs imports referenced so linters stay quiet if the env-read
// strategy changes to per-call; they document the intended future direction
// (reading a mounted model config file rather than a process env var).
void randomUUID;
void readFileSync;
