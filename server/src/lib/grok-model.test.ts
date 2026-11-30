import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { enforceGrokSingleModel, grokModelConfigured, grokModelName } from "./grok-model.js";

describe("Grok single-model policy", () => {
  const ORIGINAL = process.env.GROK_MODEL;

  beforeEach(() => {
    // grok-model.ts reads the env once at module load, so tests exercise the
    // current process state; restore afterwards to avoid cross-test leaks.
  });

  afterEach(() => {
    if (ORIGINAL === undefined) delete process.env.GROK_MODEL;
    else process.env.GROK_MODEL = ORIGINAL;
    vi.resetModules();
  });

  it("is a no-op when GROK_MODEL is unset", () => {
    delete process.env.GROK_MODEL;
    vi.resetModules();
    const { enforceGrokSingleModel, grokModelConfigured } = await import("./grok-model.js");
    const config = { provider: "opencode", model: "openrouter/anything/else" };
    expect(grokModelConfigured()).toBe(false);
    expect(enforceGrokSingleModel(config)).toBe(config);
  });

  it("forces an OpenCode runner onto GROK_MODEL", () => {
    vi.stubEnv("GROK_MODEL", "openrouter/nvidia/nemotron-3-ultra");
    vi.resetModules();
    const { enforceGrokSingleModel, grokModelName } = await import("./grok-model.js");
    const forced = enforceGrokSingleModel({ provider: "opencode", model: "openrouter/deepseek/old" });
    expect(forced).toMatchObject({ provider: "opencode", model: "openrouter/nvidia/nemotron-3-ultra" });
    expect(grokModelName()).toBe("openrouter/nvidia/nemotron-3-ultra");
  });

  it("does not force the model on non-OpenCode providers", () => {
    vi.stubEnv("GROK_MODEL", "openrouter/nvidia/nemotron-3-ultra");
    vi.resetModules();
    const { enforceGrokSingleModel } = await import("./grok-model.js");
    const codex = { provider: "codex", model: "gpt-6.1-sol" };
    expect(enforceGrokSingleModel(codex)).toBe(codex);
    const acpx = { provider: "acpx", acpxAgent: "claude", model: "claude-opus-5-5" };
    expect(enforceGrokSingleModel(acpx)).toBe(acpx);
  });

  it("is idempotent on an already-forced config", () => {
    vi.stubEnv("GROK_MODEL", "openrouter/nvidia/nemotron-3-ultra");
    vi.resetModules();
    const { enforceGrokSingleModel } = await import("./grok-model.js");
    const once = enforceGrokSingleModel({ provider: "opencode", model: "openrouter/deepseek/old" });
    expect(enforceGrokSingleModel(once)).toBe(once);
  });

  it("passes through null/undefined configs untouched", () => {
    vi.stubEnv("GROK_MODEL", "openrouter/nvidia/nemotron-3-ultra");
    vi.resetModules();
    const { enforceGrokSingleModel } = await import("./grok-model.js");
    expect(enforceGrokSingleModel(undefined)).toBeUndefined();
    expect(enforceGrokSingleModel(null)).toBeNull();
  });
});
