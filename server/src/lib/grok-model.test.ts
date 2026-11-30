import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * grok-model.ts reads GROK_MODEL once at module load. Each test stubs the env
 * and re-imports the module so the module-level constant reflects the stub.
 */
async function freshModule() {
  vi.resetModules();
  return import("./grok-model.js");
}

describe("Grok single-model policy", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("is a no-op when GROK_MODEL is unset", async () => {
    vi.stubEnv("GROK_MODEL", "");
    const { enforceGrokSingleModel, grokModelConfigured, grokModelName } = await freshModule();
    const config = { provider: "opencode", model: "openrouter/anything/else" };
    expect(grokModelConfigured()).toBe(false);
    expect(grokModelName()).toBeNull();
    expect(enforceGrokSingleModel(config)).toBe(config);
  });

  it("forces an OpenCode runner onto GROK_MODEL", async () => {
    vi.stubEnv("GROK_MODEL", "openrouter/nvidia/nemotron-3-ultra");
    const { enforceGrokSingleModel, grokModelName, grokModelConfigured } = await freshModule();
    expect(grokModelConfigured()).toBe(true);
    expect(grokModelName()).toBe("openrouter/nvidia/nemotron-3-ultra");
    const forced = enforceGrokSingleModel({ provider: "opencode", model: "openrouter/deepseek/old" });
    expect(forced).toMatchObject({ provider: "opencode", model: "openrouter/nvidia/nemotron-3-ultra" });
  });

  it("does not force the model on non-OpenCode providers", async () => {
    vi.stubEnv("GROK_MODEL", "openrouter/nvidia/nemotron-3-ultra");
    const { enforceGrokSingleModel } = await freshModule();
    const codex = { provider: "codex", model: "gpt-6.1-sol" };
    expect(enforceGrokSingleModel(codex)).toBe(codex);
    const acpx = { provider: "acpx", acpxAgent: "claude", model: "claude-opus-5-5" };
    expect(enforceGrokSingleModel(acpx)).toBe(acpx);
  });

  it("is idempotent on an already-forced config", async () => {
    vi.stubEnv("GROK_MODEL", "openrouter/nvidia/nemotron-3-ultra");
    const { enforceGrokSingleModel } = await freshModule();
    const once = enforceGrokSingleModel({ provider: "opencode", model: "openrouter/deepseek/old" });
    expect(enforceGrokSingleModel(once)).toBe(once);
  });

  it("passes through null and undefined configs untouched", async () => {
    vi.stubEnv("GROK_MODEL", "openrouter/nvidia/nemotron-3-ultra");
    const { enforceGrokSingleModel } = await freshModule();
    expect(enforceGrokSingleModel(undefined)).toBeUndefined();
    expect(enforceGrokSingleModel(null)).toBeNull();
  });
});
