import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  COMPUTED,
  createKeyScanner,
  looksLikeSecretName,
  nameWords,
  type KeyScanner,
} from "./testing/key-scan";

/**
 * AI-25 (#351), AC "A test fails if a server action accepts a parameter for the key".
 *
 * The user's provider key lives in this browser only and travels in exactly one place: the
 * `Authorization` header of a request to the provider (docs/assistant/security-verification.md).
 * That is only true while no server action and no assistant tool can be handed a key. This file
 * fails the build when
 *   - any server action (a function of a `"use server"` file, or an inline action anywhere in `src`)
 *     has a parameter, a property of its parameter's type (even one declared in another file), a
 *     secret-named property read from it, a zod key (also added with `.extend`, `.pick`...) or a
 *     FormData field whose name looks like a key, token, secret or authorization header, or whose
 *     name cannot be read from the source (explicit, justified exceptions below);
 *   - any assistant tool accepts such an argument, or accepts an argument the schema does not name;
 *   - server code reads the browser's key storage, or forwards an `Authorization` header.
 *
 * Mutation proof: the scanner's own cases below add each kind of key-carrying input to a throwaway
 * file and require it to be found; they run on every build. The same was done by hand against the
 * real actions (see the verification document).
 */

const ROOT = path.resolve(import.meta.dirname, "../../..");

function sourceFiles(dir: string): string[] {
  return (readdirSync(path.join(ROOT, dir), { recursive: true }) as string[])
    .map((f) => `${dir}/${f.split(path.sep).join("/")}`)
    .filter((f) => /\.(ts|tsx)$/.test(f) && !/\.test\.tsx?$/.test(f) && !f.includes("/testing/"));
}

const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");
const SRC = sourceFiles("src");

/** In-memory files for the scanner's own cases. They live under `src` so `zod` and `@/` resolve. */
const V = `${ROOT.split(path.sep).join("/")}/src/__scan_cases__`;
const CASES: Record<string, string> = {
  "types.ts": `export interface KeyInput { gardenId: string; apiKey: string }
export type Wrapped = { inner: { bearerToken: string } };
export type Clean = { gardenId: string; title: string };`,
  "param.ts": `"use server";\nexport async function save(apiKey: string) {}`,
  "param-key.ts": `"use server";\nexport async function save(gardenId: string, key: string) {}`,
  "inline-type.ts": `"use server";\nexport async function a(i: { gardenId: string; authorization?: string }) {}`,
  "interface.ts": `"use server";\ninterface In { bearerToken: string }\nexport async function a(i: In) {}`,
  "alias.ts": `"use server";\ntype In = { providerKey: string };\nexport async function a(i: In) {}`,
  "destructured.ts": `"use server";\nexport async function a({ api_key }: { api_key: string }) {}`,
  "imported.ts": `"use server";\nimport type { KeyInput } from "./types";\nexport async function a(i: KeyInput) {}`,
  "imported-nested.ts": `"use server";\nimport type { Wrapped } from "./types";\nexport async function a(i: Wrapped[]) {}`,
  "imported-clean.ts": `"use server";\nimport type { Clean } from "./types";\nexport async function a(i: Clean) {}`,
  "record-dot.ts": `"use server";\nexport async function a(i: Record<string, unknown>) { return i.apiKey; }`,
  "record-index.ts": `"use server";\nexport async function a(i: Record<string, unknown>) { return i["apiKey"]; }`,
  "record-computed.ts": `"use server";\nexport async function a(i: Record<string, unknown>, n: string) { return i[n]; }`,
  "record-destructure.ts": `"use server";\nexport async function a(i: unknown) { const { apiKey } = i as { apiKey?: string }; return apiKey; }`,
  "record-alias.ts": `"use server";\nexport async function a(i: unknown) { const b = i as Record<string, string>; return b.token; }`,
  "zod-object.ts": `import { z } from "zod";\nexport const s = z.strictObject({ title: z.string(), apiKey: z.string() });`,
  "zod-extend.ts": `"use server";\nimport { z } from "zod";\nexport async function a(i: unknown) { return z.object({ title: z.string() }).extend({ apiKey: z.string() }).parse(i); }`,
  "zod-extend-const.ts": `import { z } from "zod";\nconst base = z.object({ title: z.string() });\nexport const s = base.extend({ authToken: z.string() });`,
  "zod-pick.ts": `import { z } from "zod";\nconst base = z.object({ title: z.string() });\nexport const s = base.pick({ title: true, secret: true } as never);`,
  "zod-infer.ts": `"use server";\nimport { z } from "zod";\nconst s = z.strictObject({ title: z.string() }).extend({ jwt: z.string() });\nexport async function a(i: z.infer<typeof s>) {}`,
  "arrow.ts": `"use server";\nexport const act = async (secret: string) => {};`,
  "inline.tsx": `export default function P() { async function go(token: string) { "use server"; } return null; }`,
  "form.ts": `"use server";\nexport async function a(formData: FormData) { formData.get("apiKey"); formData.get("title"); }`,
  "form-computed.ts": `"use server";\nexport async function a(formData: FormData, name: string) { formData.get(name); }`,
  "clean.ts": `"use server";\nexport async function a(gardenId: string, title: string, i: { author: string; keywords: string[] }) {}`,
  "not-action.ts": `export async function a(apiKey: string) {}`,
  "private.ts": `"use server";\nasync function helper(apiKey: string) {}\nexport async function a(g: string) {}`,
};

let scanner: KeyScanner;
const SRC_ABS = SRC.map((f) => path.join(ROOT, f));
beforeAll(() => {
  scanner = createKeyScanner({
    rootNames: SRC_ABS,
    virtual: Object.fromEntries(Object.entries(CASES).map(([k, v]) => [`${V}/${k}`, v])),
    tsconfig: path.join(ROOT, "tsconfig.json"),
  });
}, 120_000);

describe("the scanner itself (mutation proof, runs on every build)", () => {
  const found = (c: string) => [...new Set(scanner.secretInputs(`${V}/${c}`).map((i) => i.name))];

  it("flags a key-like parameter of an exported server action", () => {
    expect(found("param.ts")).toEqual(["apiKey"]);
    expect(found("param-key.ts")).toEqual(["key"]);
    expect(found("arrow.ts")).toEqual(["secret"]);
  });

  it("flags a field of an inline type, a named type, an alias and a destructured parameter", () => {
    expect(found("inline-type.ts")).toEqual(["authorization"]);
    expect(found("interface.ts")).toEqual(["bearerToken"]);
    expect(found("alias.ts")).toEqual(["providerKey"]);
    expect(found("destructured.ts")).toEqual(["api_key"]);
  });

  it("follows a type imported from another file, through arrays and nesting", () => {
    expect(found("imported.ts")).toEqual(["apiKey"]);
    expect(found("imported-nested.ts")).toEqual(["bearerToken"]);
    expect(found("imported-clean.ts")).toEqual([]);
  });

  it("flags a secret-named field read from an unknown or Record parameter", () => {
    expect(found("record-dot.ts")).toEqual(["apiKey"]);
    expect(found("record-index.ts")).toEqual(["apiKey"]);
    expect(found("record-destructure.ts")).toEqual(["apiKey"]);
    expect(found("record-alias.ts")).toEqual(["token"]);
    // A computed property name cannot be checked, so it is a finding too.
    expect(found("record-computed.ts")).toEqual([COMPUTED]);
  });

  it("flags a zod key however it was added: object, extend, pick, infer", () => {
    expect(found("zod-object.ts")).toEqual(["apiKey"]);
    expect(found("zod-extend.ts")).toEqual(["apiKey"]);
    expect(found("zod-extend-const.ts")).toEqual(["authToken"]);
    expect(found("zod-pick.ts")).toEqual(["secret"]);
    expect(found("zod-infer.ts")).toEqual(["jwt"]);
  });

  it("flags an inline action (also in a component) and a form field, and a form field it cannot read", () => {
    expect(found("inline.tsx")).toEqual(["token"]);
    expect(found("form.ts")).toEqual(["apiKey"]);
    expect(found("form-computed.ts")).toEqual([COMPUTED]);
  });

  it("does not flag clean actions, nor functions that are not server actions", () => {
    expect(found("clean.ts")).toEqual([]);
    expect(found("not-action.ts")).toEqual([]);
    expect(found("private.ts")).toEqual([]);
  });

  it("knows the names", () => {
    for (const bad of [
      "apiKey",
      "API_KEY",
      "key",
      "keys",
      "keyValue",
      "providerKey",
      "secret",
      "authToken",
      "auth",
      "authHeader",
      "Authorization",
      "bearer",
      "password",
      "pwd",
      "passphrase",
      "jwt",
      "cred",
      "credential",
      "credentials",
    ])
      expect(looksLikeSecretName(bad), bad).toBe(true);
    for (const ok of [
      "gardenId",
      "taskId",
      "title",
      "dueDate",
      "keywords",
      "notes",
      "locale",
      "author",
      "authorId",
      "monkey",
      "passed",
    ])
      expect(looksLikeSecretName(ok), ok).toBe(false);
    expect(nameWords("HTTPAuthKey")).toEqual(["http", "auth", "key"]);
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
  it("scans every source file, including components and pages (the scan is not looking at nothing)", () => {
    expect(SRC.length).toBeGreaterThan(300);
    const withDirective = scanner
      .filesWithUseServer()
      .map((f) => path.relative(ROOT, f).split(path.sep).join("/"));
    for (const f of [
      "src/actions/assistant.ts",
      "src/actions/assistant-tasks.ts",
      "src/actions/assistant-plants.ts",
      "src/actions/assistant-links.ts",
      "src/actions/care-plan.ts",
      "src/actions/tasks.ts",
      "src/actions/auth.ts",
    ])
      expect(withDirective, f).toContain(f);
    // The inline action of the sign-in page is found, wherever it lives.
    expect(withDirective.some((f) => f.endsWith("sign-in/page.tsx"))).toBe(true);
    const inputs = withDirective.flatMap((f) => scanner.inputNames(path.join(ROOT, f)));
    expect(inputs.length).toBeGreaterThan(100);
  });

  it("has no parameter, typed field, field read, schema key or form field that looks like a key, token, secret or authorization", () => {
    const hits = SRC.flatMap((f) =>
      scanner.secretInputs(path.join(ROOT, f)).map((i) => `${f}: ${i.fn}(${i.name})`),
    ).filter((hit) => !ALLOWED.some((a) => hit === `${a.file}: ${a.fn}(${a.name})`));
    expect(hits).toEqual([]);
  });

  it("keeps the exceptions honest: each still exists, and none is about the assistant", () => {
    for (const a of ALLOWED) {
      expect(a.file, a.why).not.toMatch(/assistant|care-plan|tasks/);
      const hits = scanner.secretInputs(path.join(ROOT, a.file)).map((i) => `${i.fn}(${i.name})`);
      expect(hits, `stale exception: ${a.file} ${a.fn}(${a.name})`).toContain(`${a.fn}(${a.name})`);
    }
  });

  it("the assistant's own action modules have no exception at all", () => {
    for (const f of SRC.filter((x) => /actions\/(assistant|care-plan|tasks)/.test(x)))
      expect(scanner.secretInputs(path.join(ROOT, f)), f).toEqual([]);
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
