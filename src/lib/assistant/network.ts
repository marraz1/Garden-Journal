import { ASSISTANT_INSTRUCTIONS_VERSION, buildInstructions } from "./instructions";
import { ASSISTANT_TOOLS, implementedTools, type AssistantToolSpec } from "./tools";

/**
 * The in-app assistant's own agent network and manifest (AI-04, #330), built from the tool
 * registry. They are separate from the public demo's `agent/` and `public/agent/`.
 * Both objects hold only instructions and tool names: no secrets and no garden data.
 */

/** Folder the engine treats as the origin: it fetches `<base>/agent-manifest.json` from here. */
export const APP_AGENT_BASE_PATH = "/api/assistant/agent";

export const APP_NETWORK_NAME = "garden_journal";
export const APP_FRONT_AGENT = "garden_journal_assistant";
const NETWORK_FILE = `${APP_NETWORK_NAME}.network.json`;

const websiteName = (tool: AssistantToolSpec) => `website_${tool.name}`;

/** The manifest the engine reads first. No router is named: the page passes the user's own. */
export function buildAppManifest(tools: readonly AssistantToolSpec[] = ASSISTANT_TOOLS) {
  return {
    brand: "Garden Journal assistant",
    networks: [
      {
        name: APP_NETWORK_NAME,
        front_man: APP_FRONT_AGENT,
        hocon: `./${NETWORK_FILE}`,
        description: "Answers garden care questions and works on the signed-in user's own garden.",
        tags: ["garden-journal-app"],
        sample_queries: [],
      },
    ],
    llm_router: { base_url: "", mock: false, byok_router: "" },
    allowed_peers: [],
    peer_policy: { mode: "closed", deny_origins: [], note: "No partner networks." },
    deployment: {
      mode: "static",
      self_contained_runtime: true,
      browser_mock: false,
      direct_byok: true,
    },
    // Place 1 of 3 (AI-01): the manifest's agentTools.
    actions: { version: 1, agentTools: implementedTools(tools).map((t) => t.name) },
  };
}

/** The static network JSON. Lists only implemented tools, in the toolbox and in the agent's `tools`. */
export function buildAppNetwork(tools: readonly AssistantToolSpec[] = ASSISTANT_TOOLS) {
  const active = implementedTools(tools);
  return {
    metadata: {
      description: "The Garden Journal in-app assistant.",
      instructions_version: ASSISTANT_INSTRUCTIONS_VERSION,
      sample_queries: [],
    },
    // The user picks the model in the app's settings; this is only the runtime's fallback label.
    llm_config: { model_name: "user-selected" },
    max_steps: 12,
    commondefs: {},
    tools: [
      {
        name: APP_FRONT_AGENT,
        function: {
          description: "Answers garden care questions and works on the user's own garden.",
          parameters: {
            type: "object",
            properties: {
              request: { type: "string", description: "The request in plain language." },
            },
            required: ["request"],
          },
        },
        instructions: buildInstructions(active),
        // Place 3 of 3: the agent's `tools`.
        tools: active.map(websiteName),
      },
      // Place 2 of 3: the network toolbox, one entry per tool.
      ...active.map((t) => ({ name: websiteName(t), toolbox: websiteName(t) })),
    ],
  };
}

/** The files the route handler serves, by name. */
export function appAgentFiles(
  tools: readonly AssistantToolSpec[] = ASSISTANT_TOOLS,
): Record<string, unknown> {
  return {
    "agent-manifest.json": buildAppManifest(tools),
    [NETWORK_FILE]: buildAppNetwork(tools),
  };
}
