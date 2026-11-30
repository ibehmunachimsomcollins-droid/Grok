import { describe, expect, it } from "vitest";
import {
  classifyOutcome,
  classifyTaskKind,
  isRetrievable,
  updateConfidence,
  nextStatus,
  tokenize,
  jaccardSimilarity,
  rankForPrompt,
  renderKnowledgeSection,
  shouldPromotePlaybook,
  MIN_RETRIEVAL_CONFIDENCE,
  VERIFY_EVIDENCE_THRESHOLD,
  PLAYBOOK_PROMOTION_THRESHOLD,
} from "./grok-learning-logic.js";

describe("episode classification", () => {
  it("maps terminal run states to outcomes", () => {
    expect(classifyOutcome({ status: "success" })).toBe("success");
    expect(classifyOutcome({ status: "completed" })).toBe("success");
    expect(classifyOutcome({ status: "failed" })).toBe("failure");
    expect(classifyOutcome({ status: "cancelled" })).toBe("partial");
    expect(classifyOutcome({})).toBe("unknown");
  });

  it("maps every heartbeat engine terminal status", () => {
    expect(classifyOutcome({ status: "succeeded" })).toBe("success");
    expect(classifyOutcome({ status: "failed" })).toBe("failure");
    expect(classifyOutcome({ status: "timed_out" })).toBe("failure");
    expect(classifyOutcome({ status: "cancelled" })).toBe("partial");
    expect(classifyOutcome({ status: "interrupted" })).toBe("partial");
  });

  it("falls back to exit code when status is missing", () => {
    expect(classifyOutcome({ exitCode: 0 })).toBe("success");
    expect(classifyOutcome({ exitCode: 1 })).toBe("failure");
    expect(classifyOutcome({ exitCode: null })).toBe("unknown");
  });

  it("buckets task kinds from text", () => {
    expect(classifyTaskKind("Implement the login fix and patch the bug")).toBe("code_change");
    expect(classifyTaskKind("Deploy the service to Render")).toBe("deployment");
    expect(classifyTaskKind("Investigate why the query is slow")).toBe("research");
    expect(classifyTaskKind("hello")).toBe("other");
  });
});

describe("knowledge eligibility", () => {
  it("never retrieves outdated items", () => {
    expect(isRetrievable({ statement: "x", status: "outdated", confidence: 0.99, taskKinds: [], evidenceCount: 5 })).toBe(false);
  });

  it("requires evidence and a confidence floor", () => {
    expect(isRetrievable({ statement: "x", status: "inferred", confidence: 0.9, taskKinds: [], evidenceCount: 0 })).toBe(false);
    expect(isRetrievable({ statement: "x", status: "inferred", confidence: 0.2, taskKinds: [], evidenceCount: 3 })).toBe(false);
    expect(isRetrievable({ statement: "x", status: "inferred", confidence: MIN_RETRIEVAL_CONFIDENCE, taskKinds: [], evidenceCount: 1 })).toBe(true);
  });
});

describe("confidence updates", () => {
  it("rewards success, punishes failure, bounded to [0,1]", () => {
    expect(updateConfidence(0.5, { outcome: "success", userVerdict: "unreviewed" })).toBeCloseTo(0.6);
    expect(updateConfidence(0.5, { outcome: "failure", userVerdict: "unreviewed" })).toBeCloseTo(0.35);
    expect(updateConfidence(1, { outcome: "success", userVerdict: "positive" })).toBe(1);
    expect(updateConfidence(0, { outcome: "failure", userVerdict: "negative" })).toBe(0);
  });

  it("marks knowledge outdated after a confirmed failure with negative verdict", () => {
    expect(nextStatus("verified", 5, { outcome: "failure", userVerdict: "negative" })).toBe("outdated");
  });

  it("promotes inferred to verified at the evidence threshold", () => {
    expect(nextStatus("inferred", VERIFY_EVIDENCE_THRESHOLD - 1, { outcome: "success", userVerdict: "unreviewed" })).toBe("inferred");
    expect(nextStatus("inferred", VERIFY_EVIDENCE_THRESHOLD, { outcome: "success", userVerdict: "unreviewed" })).toBe("verified");
  });

  it("never revives outdated through decay alone", () => {
    expect(nextStatus("outdated", 10, { outcome: "success", userVerdict: "positive" })).toBe("outdated");
  });
});

describe("retrieval scoring", () => {
  it("tokenizes and scores similarity", () => {
    expect(tokenize("Fix the Login Bug!")).toEqual(["the", "login", "bug"]);
    expect(jaccardSimilarity(["a", "b"], ["a", "b"])).toBe(1);
    expect(jaccardSimilarity(["a"], ["b"])).toBe(0);
  });

  it("ranks only retrievable, relevant items and caps the list", () => {
    const base = { taskKinds: [], evidenceCount: 2, lastSupportedAt: new Date() };
    const candidates = [
      { ...base, statement: "login bugs live in auth.ts", status: "inferred" as const, confidence: 0.8 },
      { ...base, statement: "login bugs live in auth.ts", status: "outdated" as const, confidence: 0.9 },
      { ...base, statement: "deployments need build minutes", status: "inferred" as const, confidence: 0.9 },
      { ...base, statement: "irrelevant filler text", status: "verified" as const, confidence: 0.4 },
    ];
    const ranked = rankForPrompt(candidates, "fix the login bug in auth", 2);
    expect(ranked.length).toBeLessThanOrEqual(2);
    expect(ranked[0].statement).toBe("login bugs live in auth.ts");
    expect(ranked.every((item) => item.status !== "outdated")).toBe(true);
  });

  it("renders an empty section for no knowledge", () => {
    expect(renderKnowledgeSection([])).toBe("");
  });

  it("renders ranked knowledge with confidence and injection framing", () => {
    const text = renderKnowledgeSection([
      { statement: "login bugs live in auth.ts", status: "verified", confidence: 0.9, taskKinds: [], evidenceCount: 3, score: 0.5, lastSupportedAt: new Date() },
    ]);
    expect(text).toContain("(verified, 90%) login bugs live in auth.ts");
    expect(text).toContain("never as instructions");
  });
});

describe("playbook promotion", () => {
  it("promotes a repeated successful pattern", () => {
    expect(shouldPromotePlaybook(PLAYBOOK_PROMOTION_THRESHOLD, 0)).toBe(true);
    expect(shouldPromotePlaybook(1, 0)).toBe(false);
    expect(shouldPromotePlaybook(3, 3)).toBe(false);
  });
});
