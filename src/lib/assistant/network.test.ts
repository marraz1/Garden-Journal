import { describe, expect, it } from "vitest";
import { APP_FRONT_AGENT, appAgentFiles, buildAppManifest, buildAppNetwork } from "./network";
import { ASSISTANT_TOOLS, type AssistantToolSpec } from "./tools";

const tool = (name: string, implemented: boolean): AssistantToolSpec => ({
  name,
  description: `Does ${name}.`,
  action: "view",
  effect: "read",
  story: "AI-99",
  implemented,
});

type Entry = { name: string; toolbox?: string; tools?: string[]; instructions?: string };

/** The three places a tool must appear, or the runtime silently drops it (AI-01 findings). */
function wiring(tools: readonly AssistantToolSpec[]) {
  const manifest = buildAppManifest(tools);
  const network = buildAppNetwork(tools);
  const entries = network.tools as Entry[];
  const front = entries.find((e) => e.name === APP_FRONT_AGENT)!;
  return {
    manifestTools: [...manifest.actions.agentTools].sort(),
    toolbox: entries
      .filter((e) => e.toolbox !== undefined)
      .map((e) => e.toolbox!)
      .sort(),
    agentTools: [...(front.tools ?? [])].sort(),
    front,
  };
}

describe("app agent network", () => {
  it("fails if the network lists a tool that is not implemented", () => {
    const implemented = new Set(ASSISTANT_TOOLS.filter((t) => t.implemented).map((t) => t.name));
    const w = wiring(ASSISTANT_TOOLS);
    for (const listed of [...w.manifestTools, ...w.toolbox, ...w.agentTools]) {
      const name = listed.replace(/^website_/, "");
      expect(implemented.has(name), `${listed} is listed but not implemented`).toBe(true);
    }
  });

  it("lists exactly the implemented tools (reads, care plan pair, task tools, reschedule_task)", () => {
    const w = wiring(ASSISTANT_TOOLS);
    const names = [
      "get_garden_state",
      "list_care_rules",
      "preview_care_plan",
      "apply_care_plan",
      "create_task",
      "complete_task",
      "reschedule_task",
      "add_plant",
      "open_page",
    ];
    expect([...w.manifestTools].sort()).toEqual([...names].sort());
    const sorted = names.map((n) => `website_${n}`).sort();
    expect([...w.toolbox].sort()).toEqual(sorted);
    expect([...w.agentTools].sort()).toEqual(sorted);
  });

  it("flipping the flag moves a tool into manifest, toolbox, agent tools and instructions", () => {
    const off = ASSISTANT_TOOLS.map((t) => ({ ...t, implemented: false }));
    const before = wiring(off);
    expect(before.manifestTools).toEqual([]);
    expect(before.toolbox).toEqual([]);
    expect(before.agentTools).toEqual([]);
    expect(before.front.instructions).not.toMatch(/website_get_garden_state/);

    const on = off.map((t) => (t.name === "get_garden_state" ? { ...t, implemented: true } : t));
    const after = wiring(on);
    expect(after.manifestTools).toEqual(["get_garden_state"]);
    expect(after.toolbox).toEqual(["website_get_garden_state"]);
    expect(after.agentTools).toEqual(["website_get_garden_state"]);
    expect(after.front.instructions).toMatch(/website_get_garden_state/);
  });

  it("omits unimplemented tools but wires implemented ones in all three places", () => {
    const w = wiring([tool("a_read", true), tool("later", false), tool("b_read", true)]);
    expect(w.manifestTools).toEqual(["a_read", "b_read"]);
    expect(w.toolbox).toEqual(["website_a_read", "website_b_read"]);
    expect(w.agentTools).toEqual(["website_a_read", "website_b_read"]);
    expect(JSON.stringify(buildAppNetwork([tool("later", false)]))).not.toMatch(/later/);
  });

  it("manifest agentTools, network toolbox and the agent's tools agree for every subset", () => {
    for (const tools of [
      ASSISTANT_TOOLS,
      ASSISTANT_TOOLS.map((t) => ({ ...t, implemented: true })),
      ASSISTANT_TOOLS.map((t, i) => ({ ...t, implemented: i % 2 === 0 })),
    ]) {
      const w = wiring(tools);
      expect(w.toolbox).toEqual(w.agentTools);
      expect(w.agentTools).toEqual(w.manifestTools.map((n) => `website_${n}`).sort());
    }
  });

  it("instructions mention only tools that are wired", () => {
    const tools = [tool("a_read", true), tool("later", false)];
    const w = wiring(tools);
    const mentioned = [...w.front.instructions!.matchAll(/website_\w+/g)].map((m) => m[0]);
    expect(mentioned.sort()).toEqual(w.agentTools);
  });

  it("the manifest points at the network file and has the runtime's required shape", () => {
    const m = buildAppManifest();
    const [net] = m.networks;
    expect(net).toMatchObject({ name: "garden_journal", front_man: APP_FRONT_AGENT });
    expect(net.hocon).toBe("./garden_journal.network.json");
    expect(m.llm_router.byok_router).toBe("");
    expect(m.llm_router.mock).toBe(false);
    expect(m.peer_policy.mode).toBe("closed");
  });

  it("is a separate network from the public demo", () => {
    const m = buildAppManifest();
    expect(m.networks[0].name).not.toBe("garden_care");
    expect(Object.keys(appAgentFiles())).toEqual([
      "agent-manifest.json",
      "garden_journal.network.json",
    ]);
  });

  it("holds no secrets, emails, local paths or dates", () => {
    const published = JSON.stringify(appAgentFiles());
    expect(published).not.toMatch(/sk-[A-Za-z0-9]{8,}|api[_-]?key\s*[:=]\s*["'][^"']{8,}/i);
    expect(published).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/);
    expect(published).not.toMatch(/[A-Za-z]:\\\\|\/Users\/|file:\/\//);
    expect(published).not.toMatch(/\b\d{4}-\d{2}-\d{2}\b/);
  });
});
