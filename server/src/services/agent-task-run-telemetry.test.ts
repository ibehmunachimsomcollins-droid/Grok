import { describe, expect, it } from "vitest";
import { grokEpisodeTaskSummary, readUsageCostCents } from "./agent-task-run-telemetry.js";

describe("grokEpisodeTaskSummary", () => {
  const runId = "11111111-1111-4111-8111-111111111111";
  const agentId = "22222222-2222-4222-8222-222222222222";

  it("prefers the trigger detail when present", () => {
    expect(grokEpisodeTaskSummary("Fix the login bug", {}, runId, agentId)).toBe("Fix the login bug");
    expect(grokEpisodeTaskSummary("  spaced  ", {}, runId, agentId)).toBe("spaced");
  });

  it("falls back to the snapshot goal when the trigger is empty", () => {
    expect(grokEpisodeTaskSummary("", { goal: "Deploy the service" }, runId, agentId)).toBe("Deploy the service");
    expect(grokEpisodeTaskSummary(null, { goal: "Deploy the service" }, runId, agentId)).toBe("Deploy the service");
  });

  it("falls back to a stable run identity when neither exists", () => {
    expect(grokEpisodeTaskSummary(undefined, {}, runId, agentId)).toBe(`Run ${runId} for agent ${agentId}`);
    expect(grokEpisodeTaskSummary("", { goal: "" }, runId, agentId)).toBe(`Run ${runId} for agent ${agentId}`);
  });

  it("ignores non-string goals", () => {
    expect(grokEpisodeTaskSummary("", { goal: 42 }, runId, agentId)).toBe(`Run ${runId} for agent ${agentId}`);
  });
});

describe("readUsageCostCents", () => {
  it("converts USD to cents", () => {
    expect(readUsageCostCents({ costUsd: 0.1234 })).toBe(12);
    expect(readUsageCostCents({ cost_usd: 1.0 })).toBe(100);
  });

  it("accepts pre-computed cents", () => {
    expect(readUsageCostCents({ costCents: 55 })).toBe(55);
    expect(readUsageCostCents({ cost_cents: 55 })).toBe(55);
  });

  it("returns 0 for missing, negative, or malformed cost instead of guessing", () => {
    expect(readUsageCostCents({})).toBe(0);
    expect(readUsageCostCents({ costUsd: -1 })).toBe(0);
    expect(readUsageCostCents({ costUsd: "free" })).toBe(0);
    expect(readUsageCostCents({ costUsd: Number.NaN })).toBe(0);
  });

  it("prefers USD over cents when both exist", () => {
    expect(readUsageCostCents({ costUsd: 0.5, costCents: 999 })).toBe(50);
  });
});
