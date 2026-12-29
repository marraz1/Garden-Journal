import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Guards the published agent network (AW-25) and manifest (AW-26). The HOCON and manifest sources
// live in agent/; `npm run agent:build` publishes them to public/agent/. `npm run agent:check`
// (build_network.mjs --check) covers staleness and the zero-warning gate; this covers the contract.
const root = process.cwd();
const text = (rel: string) => readFileSync(path.join(root, rel), "utf8");
const json = (rel: string) => JSON.parse(text(rel)) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

type Agent = { name: string; instructions: string; tools: string[] };
const network = json("public/agent/garden_care.network.json");
// The runtime expands {placeholders} from commondefs once; do the same so the tests read what the model reads.
const replacements = network.commondefs.replacement_strings as Record<string, string>;
const expand = (s: string) => s.replace(/\{(\w+)\}/g, (m, k) => replacements[k] ?? m);
// Toolbox entries (website_*) only name an action; the two real agents carry instructions.
const agents = new Map<string, Agent>(
  (network.tools as Agent[])
    .filter((a) => typeof a.instructions === "string")
    .map((a) => [a.name, { ...a, instructions: expand(a.instructions) }]),
);
const manifest = json("agent/agent-manifest.json");
const websiteTools = (a: Agent) => a.tools.filter((t) => t.startsWith("website_")).sort();

describe("garden_care network (AW-25)", () => {
  const front = agents.get("garden_assistant")!;
  const planner = agents.get("care_planner")!;

  it("AC-1: has the front agent and the specialist", () => {
    expect(front).toBeDefined();
    expect(planner).toBeDefined();
    expect(front.tools).toContain("care_planner");
  });

  it("AC-2: only the front agent can apply a plan; each agent lists exactly its tools", () => {
    expect(websiteTools(front)).toEqual(
      [
        "website_add_plant",
        "website_apply_care_plan",
        "website_complete_task",
        "website_get_garden_state",
        "website_list_care_rules",
        "website_preview_care_plan",
        "website_reschedule_task",
      ].sort(),
    );
    expect(websiteTools(planner)).toEqual(
      ["website_get_garden_state", "website_list_care_rules", "website_preview_care_plan"].sort(),
    );
    for (const agent of agents.values()) {
      if (agent.name !== "garden_assistant")
        expect(agent.tools).not.toContain("website_apply_care_plan");
    }
    // The planner has no write or irreversible tools at all.
    for (const w of ["add_plant", "complete_task", "reschedule_task", "apply_care_plan"]) {
      expect(planner.tools).not.toContain(`website_${w}`);
    }
  });

  it("AC-3: instructions require grounding, preview before apply, the label notice and the visitor's language", () => {
    expect(front.instructions).toMatch(/come only from website_\* tool results/);
    expect(front.instructions).toMatch(/preview first/i);
    expect(front.instructions).toMatch(/only after the visitor has seen the preview/);
    expect(front.instructions).toMatch(/spraying task, repeat the label and pre-harvest notice/);
    expect(planner.instructions).toMatch(/spraying task, include the label and pre-harvest notice/);
    for (const a of [front, planner]) {
      expect(a.instructions).toMatch(/language the visitor writes in/);
    }
  });

  it("AC-4: instructions list what the site cannot do", () => {
    for (const a of [front, planner]) {
      expect(a.instructions).toMatch(/recommend a spray product or a dose/);
      expect(a.instructions).toMatch(/diagnose a plant disease/);
      expect(a.instructions).toMatch(/forecast the weather/);
      expect(a.instructions).toMatch(/regions other than/);
      expect(a.instructions).toMatch(/while the browser tab is closed/);
    }
  });

  it("AC-5: no dataset content, keys or personal data in the published files", () => {
    const published = [
      text("agent/garden_care.hocon"),
      text("public/agent/garden_care.network.json"),
      text("public/agent/agent-manifest.json"),
    ].join("\n");
    expect(published).not.toMatch(/sk-[A-Za-z0-9]{8,}|api[_-]?key\s*[:=]\s*["'][^"']{8,}/i);
    expect(published).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/); // no email addresses
    expect(published).not.toMatch(
      /\$\{|\b[A-Za-z]:\\{1,2}(?:Users|Windows|app)\b|\/Users\/|file:\/\//,
    );
    // Rule ids and dates come from tool results, never the prompt.
    expect(published).not.toMatch(/\b\d{4}-\d{2}-\d{2}\b/);
    expect(published).not.toMatch(/\b(?:apple|pear|plum|cherry)-[a-z-]+-\d+\b/);
    // No demo mode and no unresolved template placeholders.
    expect(published).not.toMatch(/demo_mode|TODO|<network_name>|<Site name>/);
  });

  it("keeps each agent within the build's instruction budget", () => {
    for (const a of agents.values()) {
      if (a.name.startsWith("website_")) continue;
      expect(a.instructions.length).toBeLessThanOrEqual(5000);
    }
  });
});

describe("agent manifest (AW-26)", () => {
  const published = json("public/agent/agent-manifest.json");

  it("AC-1: network entry, brand, theme and static deployment", () => {
    const [net] = manifest.networks;
    expect(manifest.networks).toHaveLength(1);
    expect(net).toMatchObject({
      name: "garden_care",
      front_man: "garden_assistant",
      hocon: "./garden_care.network.json",
    });
    expect(net.description).toBeTruthy();
    expect(net.sample_queries.length).toBeGreaterThanOrEqual(4);
    // The decline sample is in both the manifest and the HOCON metadata.
    expect(net.sample_queries.some((q: string) => /pesticide/i.test(q))).toBe(true);
    expect(manifest.brand).toBeTruthy();
    expect(manifest.theme.primary).toMatch(/^#[0-9a-f]{6}$/i);
    expect(manifest.deployment.mode).toBe("static");
  });

  it("AC-2: hosted Otari over https, BYOK, no publisher funding, no mock", () => {
    const r = manifest.llm_router;
    expect(r.base_url).toMatch(/^https:\/\/api\.otari\.ai\//);
    expect(r.byok_router).toMatch(/^https:\/\//);
    expect(r.mock).toBe(false);
    expect("publisher_funded" in r).toBe(false);
    expect(manifest.deployment.browser_mock).toBe(false);
  });

  it("AC-3: closed peer policy and no partners called", () => {
    expect(manifest.peer_policy.mode).toBe("closed");
    expect(manifest.allowed_peers).toEqual([]);
    // Every partner the agents call must be listed; none is called, so none may appear in tools.
    for (const a of agents.values()) {
      expect(a.tools.filter((t) => /^https?:/.test(t))).toEqual([]);
    }
  });

  it("AC-4: agentTools lists every action the agents use, and the generated files exist", () => {
    const tools: string[] = manifest.actions.agentTools;
    const used = new Set(
      [...agents.values()].flatMap((a) =>
        a.tools.filter((t) => t.startsWith("website_")).map((t) => t.slice(8)),
      ),
    );
    for (const u of used) expect(tools).toContain(u);
    expect([...tools].sort()).toEqual(
      [
        "add_plant",
        "apply_care_plan",
        "complete_task",
        "get_garden_state",
        "list_care_rules",
        "preview_care_plan",
        "reschedule_task",
      ].sort(),
    );
    expect(manifest.actions.bridge).toBe("./bridge/action-bridge.html");
    for (const f of [
      "public/agent/garden_care.network.json",
      "public/agent/agent-mcp.json",
      "public/agent/links.json",
      "public/agent/.well-known/gardencare.json",
      "public/agent/.well-known/gardencare-agent.json",
      "public/agent/bridge/action-bridge.html",
      "public/agent/bridge/agent-manifest.json",
    ]) {
      expect(text(f).length, f).toBeGreaterThan(0);
    }
  });

  it("AC-5: the network name is ASCII letters, digits, '-', '_' and '.' and matches the HOCON file", () => {
    const name = manifest.networks[0].name as string;
    expect(name).toMatch(/^[A-Za-z0-9._-]+$/);
    expect(text(`agent/${name}.hocon`).length).toBeGreaterThan(0);
    expect(manifest.linking.exports[0].network).toBe(name);
    expect(manifest.agent_mcp.network).toBe(name);
  });

  it("the published manifest is a byte copy of the source", () => {
    expect(published).toEqual(manifest);
    expect(text("public/agent/agent-manifest.json")).toBe(text("agent/agent-manifest.json"));
  });
});
