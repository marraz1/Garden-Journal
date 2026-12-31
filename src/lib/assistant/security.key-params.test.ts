import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { inputNames, looksLikeSecretName, secretInputs } from "./testing/key-scan";

/**
 * AI-25 (#351), AC "A test fails if a server action accepts a parameter for the key".
 *
 * The user's provider key lives in this browser only and travels in exactly one place: the
 * `Authorization` header of a request to the provider (docs/assistant/security-verification.md).
 * That is only true while no server action and no assistant tool can be handed a key. This file
 * fails the build when
 *   - any server action (a function of a `"use server"` file or an inline action) has a parameter,
 *     a field of its input type or a zod key whose name looks like a key, token, secret or
 *     authorization header (explicit, justified exceptions below);
 *   - any assistant tool accepts such an argument, or accepts an argument the schema does not name;
 *   - server code reads the browser's key storage, or forwards an `Authorization` header.
 *
 * Mutation proof: add `apiKey: string` to an action's parameters, or `apiKey` to a tool's schema, and
 * the matching test below fails (run once by hand and recorded in the verification document; the
 * scanner's own cases below keep proving it on every run).
 */

const ROOT = path.resolve(import.meta.dirname, "../../..");

function sourceFiles(dir: string): string[] {
  return (readdirSync(path.join(ROOT, dir), { recursive: true }) as string[])
    .map((f) => `${dir}/${f.split(path.sep).join("/")}`)
    .filter((f) => /\.(ts|tsx)$/.test(f) && !/\.test\.tsx?$/.test(f) && !f.includes("/testing/"));
}

const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");
const SRC = sourceFiles("src");

describe("the scanner itself (mutation proof)", () => {
  const flagged = (src: string) => secretInputs(src).map((i) => i.name);

  it("flags a key-like parameter of an exported server action", () => {
    expect(flagged(`"use server";\nexport async function save(apiKey: string) {}`)).toEqual([
      "apiKey",
    ]);
    expect(
      flagged(`"use server";\nexport async function save(gardenId: string, key: string) {}`),
    ).toEqual(["key"]);
  });

  it("flags a field of an inline type, of a named type, and of a destructured parameter", () => {
    expect(
      flagged(
        `"use server";\nexport async function a(i: { gardenId: string; authorization?: string }) {}`,
      ),
    ).toEqual(["authorization"]);
    expect(
      flagged(
        `"use server";\ninterface In { bearerToken: string }\nexport async function a(i: In) {}`,
      ),
    ).toEqual(["bearerToken"]);
    expect(
      flagged(
        `"use server";\ntype In = { providerKey: string };\nexport async function a(i: In) {}`,
      ),
    ).toEqual(["providerKey"]);
    expect(
      flagged(`"use server";\nexport async function a({ api_key }: { api_key: string }) {}`),
    ).toEqual(["api_key", "api_key"]);
  });

  it("flags a zod key and an arrow function action, and an inline action of a page", () => {
    expect(flagged(`const s = z.strictObject({ title: z.string(), apiKey: z.string() });`)).toEqual(
      ["apiKey"],
    );
    expect(flagged(`"use server";\nexport const act = async (secret: string) => {};`)).toEqual([
      "secret",
    ]);
    expect(
      flagged(`export default function P() { async function go(token: string) { "use server"; } }`),
    ).toEqual(["token"]);
  });

  it("does not flag clean actions, nor functions that are not server actions", () => {
    expect(
      flagged(`"use server";\nexport async function a(gardenId: string, title: string) {}`),
    ).toEqual([]);
    // Not a server action: no directive anywhere.
    expect(flagged(`export async function a(apiKey: string) {}`)).toEqual([]);
    // Not exported from a "use server" file: a private helper is not callable from the browser.
    expect(
      flagged(
        `"use server";\nasync function helper(apiKey: string) {}\nexport async function a(g: string) {}`,
      ),
    ).toEqual([]);
  });

  it("flags a form field read by name", () => {
    expect(
      flagged(
        `"use server";\nexport async function a(formData: FormData) { formData.get("apiKey"); formData.get("title"); }`,
      ),
    ).toEqual(["apiKey"]);
  });

  it("knows the names", () => {
    for (const bad of [
      "apiKey",
      "API_KEY",
      "key",
      "providerKey",
      "secret",
      "authToken",
      "Authorization",
      "bearer",
      "password",
    ])
      expect(looksLikeSecretName(bad), bad).toBe(true);
    for (const ok of ["gardenId", "taskId", "title", "dueDate", "keywords", "notes", "locale"])
      expect(looksLikeSecretName(ok), ok).toBe(false);
  });

  it("lists every input name it saw (so a silent empty result would be noticed)", () => {
    const names = inputNames(
      `"use server";\nexport async function a(gardenId: string, i: { title: string }) {}`,
    );
    expect(names.map((n) => n.name)).toEqual(["gardenId", "i", "title"]);
  });
});

/**
 * Inputs that match the name pattern but have nothing to do with the assistant's provider key. Each
 * entry says why it is allowed. A stale entry (the input no longer exists) fails the test, so the
 * list cannot grow into a blanket exception. None is in an assistant, task or plan action.
 */
const ALLOWED: { file: string; fn: string; name: string; why: string }[] = [
  {
    file: "src/lib/validation.ts",
    fn: "<schema>",
    name: "password",
    why: "account sign-up, sign-in and reset forms",
  },
  {
    file: "src/lib/validation.ts",
    fn: "<schema>",
    name: "token",
    why: "the emailed password-reset token",
  },
  {
    file: "src/lib/validation.ts",
    fn: "<schema>",
    name: "colorKey",
    why: "a bed's colour name, not a secret",
  },
  {
    file: "src/actions/invites.ts",
    fn: "redeemInvite",
    name: "token",
    why: "a garden invitation link's token",
  },
];

describe("no server action takes a key (repository-wide)", () => {
  const actionFiles = SRC.filter((f) => /^src\/(actions|app|lib)\//.test(f)).filter((f) => {
    const text = read(f);
    return text.includes("use server") || f === "src/lib/validation.ts";
  });

  it("finds the action modules (the scan is not looking at nothing)", () => {
    expect(actionFiles.length).toBeGreaterThanOrEqual(15);
    for (const f of [
      "src/actions/assistant.ts",
      "src/actions/assistant-tasks.ts",
      "src/actions/assistant-plants.ts",
      "src/actions/assistant-links.ts",
      "src/actions/care-plan.ts",
      "src/actions/tasks.ts",
      "src/actions/auth.ts",
    ])
      expect(actionFiles, f).toContain(f);
    const inputs = actionFiles.flatMap((f) => inputNames(read(f), f));
    expect(inputs.length).toBeGreaterThan(100);
  });

  it("has no parameter, field or schema key that looks like a key, token, secret or authorization", () => {
    const hits = actionFiles
      .flatMap((f) => secretInputs(read(f), f).map((i) => `${f}: ${i.fn}(${i.name})`))
      .filter((hit) => !ALLOWED.some((a) => hit === `${a.file}: ${a.fn}(${a.name})`));
    expect(hits).toEqual([]);
  });

  it("keeps the exceptions honest: each still exists, and none is about the assistant", () => {
    for (const a of ALLOWED) {
      expect(a.file, a.why).not.toMatch(/assistant|care-plan|tasks/);
      const hits = secretInputs(read(a.file), a.file).map((i) => `${i.fn}(${i.name})`);
      expect(hits, `stale exception: ${a.file} ${a.fn}(${a.name})`).toContain(`${a.fn}(${a.name})`);
    }
  });

  it("the assistant's own action modules have no exception at all", () => {
    for (const f of actionFiles.filter((x) => /assistant|care-plan|tasks/.test(x)))
      expect(secretInputs(read(f), f), f).toEqual([]);
  });
});

// The handlers import the real server actions; only their shape is read here, nothing runs.
vi.mock("server-only", () => ({}));
vi.mock("@/actions/assistant", () => ({ getAssistantGardenState: vi.fn() }));
vi.mock("@/actions/assistant-care-rules", () => ({ listCareRulesForAssistant: vi.fn() }));
vi.mock("@/actions/assistant-links", () => ({ openPageForAssistant: vi.fn() }));
vi.mock("@/actions/assistant-plants", () => ({ addPlantFromAssistant: vi.fn() }));
vi.mock("@/actions/assistant-tasks", () => ({
  createTaskForAssistant: vi.fn(),
  completeTaskForAssistant: vi.fn(),
  undoCompleteTaskForAssistant: vi.fn(),
}));
vi.mock("@/actions/tasks", () => ({ rescheduleTask: vi.fn() }));
vi.mock("@/actions/care-plan", () => ({ suggestCarePlan: vi.fn(), acceptCarePlanReport: vi.fn() }));

/** Every property name in a JSON schema, at any depth, and every object node that is not closed. */
function walkSchema(
  node: unknown,
  where: string,
  names: string[],
  open: string[],
  mustBeClosed = true,
): void {
  if (node === null || typeof node !== "object") return;
  const n = node as Record<string, unknown>;
  if (n.type === "object" && mustBeClosed && n.additionalProperties !== false) open.push(where);
  if (n.properties && typeof n.properties === "object") {
    for (const [k, v] of Object.entries(n.properties as Record<string, unknown>)) {
      names.push(k);
      walkSchema(v, `${where}.${k}`, names, open);
    }
  }
  if (n.items) walkSchema(n.items, `${where}[]`, names, open);
}

describe("no assistant tool takes a key", () => {
  it("has no argument that looks like a key, and every object schema is closed", async () => {
    const { ASSISTANT_HANDLERS } = await import("./handlers");
    const { ASSISTANT_TOOLS } = await import("./tools");
    const all: string[] = [];
    for (const [tool, handler] of Object.entries(ASSISTANT_HANDLERS)) {
      const names: string[] = [];
      const open: string[] = [];
      walkSchema(handler.inputSchema, tool, names, open);
      all.push(...names);
      expect(names.filter(looksLikeSecretName), `${tool} argument names`).toEqual([]);
      // `additionalProperties: false`: a model cannot slip an extra field (a key) into the call.
      expect(open, `${tool} must not accept unnamed fields`).toEqual([]);
    }
    expect(all.length).toBeGreaterThan(10);
    // The handler table and the registry name the same tools, so no tool escapes the scan.
    expect(Object.keys(ASSISTANT_HANDLERS).sort()).toEqual(
      ASSISTANT_TOOLS.filter((t) => t.implemented)
        .map((t) => t.name)
        .sort(),
    );
    for (const tool of ASSISTANT_TOOLS) {
      expect(tool.description, tool.name).not.toMatch(
        /api[\s_-]?key|bearer|authorization|password|secret/i,
      );
      expect(looksLikeSecretName(tool.name), tool.name).toBe(false);
    }
  });

  it("the scan would catch a tool schema that accepts a key", () => {
    const names: string[] = [];
    const open: string[] = [];
    walkSchema(
      { type: "object", properties: { title: { type: "string" }, apiKey: { type: "string" } } },
      "bad",
      names,
      open,
    );
    expect(names.filter(looksLikeSecretName)).toEqual(["apiKey"]);
    expect(open).toEqual(["bad"]);
  });

  it("the handler module itself never touches the key or its storage", () => {
    const text = read("src/lib/assistant/handlers.ts");
    expect(text).not.toMatch(
      /ai-storage|byokKey|localStorage|sessionStorage|SETUP_STORAGE_KEY|\.key\b|Authorization/,
    );
    const ctx = text
      .slice(
        text.indexOf("export interface AssistantToolContext"),
        text.indexOf("export interface CarePlanApproval"),
      )
      .split("\n")
      .filter((l) => !/^\s*(\/\*\*|\*|\/\/)/.test(l))
      .join("\n");
    expect(ctx).not.toMatch(/key|token|secret/i);
  });
});

/** Server code: anything the browser can reach with a request to our origin. */
const SERVER_FILES = SRC.filter(
  (f) =>
    /^src\/(actions|db)\//.test(f) ||
    /^src\/app\/.*\/route\.ts$/.test(f) ||
    /^src\/app\/.*\/(page|layout)\.tsx$/.test(f) ||
    ["src/proxy.ts", "src/lib/guards.ts", "src/lib/auth.ts", "src/lib/auth.config.ts"].includes(
      f,
    ) ||
    read(f).includes('import "server-only"'),
);

describe("server code never reads the browser's key storage, never forwards Authorization", () => {
  it("covers the server files (the check is not looking at nothing)", () => {
    expect(SERVER_FILES.length).toBeGreaterThan(30);
    expect(SERVER_FILES).toContain("src/actions/assistant-tasks.ts");
    expect(SERVER_FILES).toContain("src/proxy.ts");
    expect(SERVER_FILES.some((f) => f.includes("api/assistant/agent"))).toBe(true);
  });

  it("does not mention the setup storage names, the demo's names or the storage module", () => {
    const hits = SERVER_FILES.filter((f) =>
      /gj-ai-|nsweb[-_]|SETUP_STORAGE_KEY|APP_STORAGE_KEYS|assistant\/ai-(storage|connect|test-request|providers)|from "\.\/ai-(storage|connect|test-request)"/.test(
        read(f),
      ),
    );
    expect(hits).toEqual([]);
  });

  it("does not read or set an Authorization header (an inbound one is never passed on)", () => {
    const hits = SERVER_FILES.filter((f) => /authorization/i.test(read(f)));
    expect(hits).toEqual([]);
  });

  it("the only code that sends the key is the client side of the assistant, to the provider", () => {
    // Every file that mentions an Authorization header or the key storage is client-side code.
    const mention = SRC.filter((f) => /authorization|gj-ai-setup|SETUP_STORAGE_KEY/i.test(read(f)));
    expect(mention.length).toBeGreaterThan(0);
    for (const f of mention) {
      expect(f, f).toMatch(/^src\/(lib\/assistant|components\/assistant)\//);
      const text = read(f);
      expect(text, f).not.toMatch(/^\s*["']use server["']/m);
      expect(text, f).not.toContain('import "server-only"');
    }
  });

  it("does not put a key in a URL: the assistant client builds no query string from the key", () => {
    for (const f of SRC.filter((x) => /^src\/(lib|components)\/assistant\//.test(x))) {
      expect(read(f), f).not.toMatch(/[?&](api_?key|key|token|access_token)=\$\{[^}]*key/i);
    }
  });
});
