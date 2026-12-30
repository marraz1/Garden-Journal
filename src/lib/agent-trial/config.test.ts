import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/dev/agent-trial/[file]/route";
import { agentTrialEnabled, trialFiles, trialManifest, trialNetwork, TRIAL_TOOL } from "./config";

afterEach(() => vi.unstubAllEnvs());

const call = (file: string) => GET(new Request("http://x/"), { params: Promise.resolve({ file }) });

describe("AI-01 trial gate", () => {
  it("is on outside production and off in production", () => {
    vi.stubEnv("NODE_ENV", "development");
    expect(agentTrialEnabled()).toBe(true);
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("AGENT_TRIAL", "");
    expect(agentTrialEnabled()).toBe(false);
    vi.stubEnv("AGENT_TRIAL", "1");
    expect(agentTrialEnabled()).toBe(true);
  });

  it("serves the manifest and network in dev and 404s in production or for other files", async () => {
    vi.stubEnv("NODE_ENV", "development");
    expect((await call("agent-manifest.json")).status).toBe(200);
    expect(await (await call("trial.network.json")).json()).toEqual(trialNetwork);
    expect((await call("links.json")).status).toBe(404);
    expect((await call("__proto__")).status).toBe(404);
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("AGENT_TRIAL", "");
    expect((await call("agent-manifest.json")).status).toBe(404);
  });
});

describe("AI-01 trial network", () => {
  it("is one agent with one read-only tool, wired to the manifest", () => {
    const agents = trialNetwork.tools.filter((t) => "instructions" in t);
    expect(agents).toHaveLength(1);
    expect(trialManifest.actions.agentTools).toEqual([TRIAL_TOOL]);
    expect(trialManifest.networks[0].front_man).toBe(agents[0].name);
    expect(agents[0].tools).toEqual([`website_${TRIAL_TOOL}`]);
    expect(trialManifest.networks[0].hocon).toBe("./trial.network.json");
    expect(Object.keys(trialFiles).sort()).toEqual(["agent-manifest.json", "trial.network.json"]);
  });

  it("names no router and carries no key", () => {
    expect(trialManifest.llm_router).toEqual({ base_url: "", mock: false, byok_router: "" });
    expect(JSON.stringify(trialFiles)).not.toMatch(/sk-|Bearer|api[_-]?key/i);
  });
});
