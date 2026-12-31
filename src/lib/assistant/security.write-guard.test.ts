import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * AI-25 (#351), D8: a new write action cannot skip the viewer test by not being in the tool registry.
 *
 * `assistant-write-access.test.ts` proves the tools and the actions the assistant reaches refuse a
 * viewer. This file covers everything else in `src/actions`: every exported function that itself
 * inserts, updates, deletes or opens a transaction must ask who is calling (`requireGardenAccess`,
 * `requireUser` or `auth()`) in its own body, or be on the list below with a reason. A function that
 * only delegates to another action is not a writer here; the action it calls is checked in turn.
 */

const ROOT = path.resolve(import.meta.dirname, "../../..");
const ACTION_DIR = path.join(ROOT, "src/actions");

const WRITES = /\.(insert|update|delete|transaction)\s*\(/;
const ASKS_WHO = /\b(requireGardenAccess|requireUser|auth)\s*\(/;

interface Fn {
  file: string;
  name: string;
  writes: boolean;
  asks: boolean;
}

/** Where a helper function can be found: its body and the file it lives in. */
interface Resolved {
  file: string;
  sf: ts.SourceFile;
  body: ts.Node;
}

const parsed = new Map<string, ts.SourceFile | null>();
function parseFile(file: string): ts.SourceFile | null {
  if (!parsed.has(file)) {
    try {
      parsed.set(
        file,
        ts.createSourceFile(
          file,
          readFileSync(file, "utf8"),
          ts.ScriptTarget.Latest,
          true,
          ts.ScriptKind.TSX,
        ),
      );
    } catch {
      parsed.set(file, null);
    }
  }
  return parsed.get(file) ?? null;
}

const isUseServerFile = (sf: ts.SourceFile) =>
  sf.statements.some(
    (s) =>
      ts.isExpressionStatement(s) &&
      ts.isStringLiteral(s.expression) &&
      s.expression.text === "use server",
  );

/** Every function declared at the top level of a file (exported or not), by name. */
function topLevelFunctions(sf: ts.SourceFile): Map<string, ts.Node> {
  const out = new Map<string, ts.Node>();
  for (const s of sf.statements) {
    if (ts.isFunctionDeclaration(s) && s.name && s.body) out.set(s.name.text, s.body);
    else if (ts.isVariableStatement(s)) {
      for (const d of s.declarationList.declarations) {
        const init = d.initializer;
        if (
          ts.isIdentifier(d.name) &&
          init &&
          (ts.isArrowFunction(init) || ts.isFunctionExpression(init))
        )
          out.set(d.name.text, init.body);
      }
    }
  }
  return out;
}

/** `import { a, b as c } from "@/lib/x"` -> local name to the file it resolves to (project files only). */
function importedFiles(sf: ts.SourceFile): Map<string, { file: string; name: string }> {
  const out = new Map<string, { file: string; name: string }>();
  for (const s of sf.statements) {
    if (!ts.isImportDeclaration(s) || !ts.isStringLiteral(s.moduleSpecifier)) continue;
    const spec = s.moduleSpecifier.text;
    const base = spec.startsWith("@/")
      ? path.join(ROOT, "src", spec.slice(2))
      : spec.startsWith(".")
        ? path.resolve(path.dirname(sf.fileName), spec)
        : null;
    if (!base) continue;
    const file = [`${base}.ts`, `${base}.tsx`, path.join(base, "index.ts")].find((f) => {
      try {
        readFileSync(f);
        return true;
      } catch {
        return false;
      }
    });
    const bindings = s.importClause?.namedBindings;
    if (!file || !bindings || !ts.isNamedImports(bindings)) continue;
    for (const el of bindings.elements)
      out.set(el.name.text, { file, name: (el.propertyName ?? el.name).text });
  }
  return out;
}

/** Names called as plain functions in a body: `helper(x)`, not `obj.method(x)`. */
function calledNames(body: ts.Node): string[] {
  const out = new Set<string>();
  const visit = (n: ts.Node) => {
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) out.add(n.expression.text);
    ts.forEachChild(n, visit);
  };
  visit(body);
  return [...out];
}

/**
 * What a function does, following calls to helpers in the same file and to helpers imported from
 * other project files (not from other `"use server"` modules: those are actions and are checked on
 * their own). Depth-limited; a helper it cannot find is skipped, which is the limit the document states.
 */
function closure(start: Resolved, depth = 0, seen = new Set<ts.Node>()) {
  const result = { writes: false, asks: false };
  const walk = (fn: Resolved, d: number) => {
    if (seen.has(fn.body) || d > 4) return;
    seen.add(fn.body);
    const text = fn.body.getText(fn.sf);
    if (WRITES.test(text)) result.writes = true;
    if (ASKS_WHO.test(text)) result.asks = true;
    const local = topLevelFunctions(fn.sf);
    const imports = importedFiles(fn.sf);
    for (const name of calledNames(fn.body)) {
      const here = local.get(name);
      if (here) {
        walk({ file: fn.file, sf: fn.sf, body: here }, d + 1);
        continue;
      }
      const imp = imports.get(name);
      const other = imp ? parseFile(imp.file) : null;
      if (!imp || !other || isUseServerFile(other)) continue;
      const body = topLevelFunctions(other).get(imp.name);
      if (body) walk({ file: imp.file, sf: other, body }, d + 1);
    }
  };
  walk(start, depth);
  return result;
}

/** Exported functions of every `"use server"` module under src/actions, with what their closure does. */
export function actionFunctions(source: string, file: string, abs?: string): Fn[] {
  const sf = ts.createSourceFile(
    abs ?? file,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  if (!isUseServerFile(sf)) return [];
  const out: Fn[] = [];
  const exported = (n: ts.Node) =>
    ts.canHaveModifiers(n) &&
    (ts.getModifiers(n) ?? []).some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
  const add = (name: string, body: ts.Node | undefined) => {
    if (!body) return;
    const { writes, asks } = closure({ file: abs ?? file, sf, body });
    out.push({ file, name, writes, asks });
  };
  for (const s of sf.statements) {
    if (ts.isFunctionDeclaration(s) && exported(s)) add(s.name?.text ?? "default", s.body);
    else if (ts.isVariableStatement(s) && exported(s)) {
      for (const d of s.declarationList.declarations) {
        const init = d.initializer;
        if (init && (ts.isArrowFunction(init) || ts.isFunctionExpression(init)))
          add(ts.isIdentifier(d.name) ? d.name.text : "anonymous", init.body);
      }
    }
  }
  return out;
}

/**
 * Writers that do not call the guard in their own body, with the reason. Each must still exist and
 * still write without asking, so the list cannot go stale. None may be an assistant or a garden-data
 * action: those must ask.
 */
const NO_GUARD_IN_BODY: { file: string; name: string; why: string }[] = [
  {
    file: "src/actions/auth.ts",
    name: "signUpWithPassword",
    why: "creates the caller's own account; nobody is signed in yet",
  },
  {
    file: "src/actions/auth.ts",
    name: "requestPasswordReset",
    why: "signed-out flow; always reports success, never reveals whether an address is registered",
  },
  {
    file: "src/actions/auth.ts",
    name: "resetPassword",
    why: "signed-out flow; authorised by the emailed one-time token (stored only as a hash)",
  },
];

const files = (readdirSync(ACTION_DIR) as string[])
  .filter((f) => /\.ts$/.test(f) && !/\.test\.ts$/.test(f))
  .map((f) => `src/actions/${f}`);
const fns = files.flatMap((f) =>
  actionFunctions(readFileSync(path.join(ROOT, f), "utf8"), f, path.join(ROOT, f)),
);

describe("every action that writes asks who is calling", () => {
  it("finds the actions (the scan is not looking at nothing)", () => {
    expect(files.length).toBeGreaterThan(15);
    expect(fns.length).toBeGreaterThan(40);
    const writers = fns.filter((f) => f.writes);
    expect(writers.length).toBeGreaterThan(25);
    for (const name of ["createTask", "rescheduleTask", "acceptCarePlanReport"])
      expect(
        fns.find((f) => f.name === name),
        name,
      ).toMatchObject({ writes: true, asks: true });
  });

  it("no exported writer skips requireGardenAccess / requireUser / auth() unless listed with a reason", () => {
    const bare = fns
      .filter((f) => f.writes && !f.asks)
      .filter((f) => !NO_GUARD_IN_BODY.some((a) => a.file === f.file && a.name === f.name))
      .map((f) => `${f.file}: ${f.name}`);
    expect(bare, "ask who is calling, or add a reasoned entry to NO_GUARD_IN_BODY").toEqual([]);
  });

  it("the exceptions are still needed, and none is an assistant action", () => {
    for (const a of NO_GUARD_IN_BODY) {
      expect(a.file, a.why).toBe("src/actions/auth.ts");
      const f = fns.find((x) => x.file === a.file && x.name === a.name);
      expect(f, `stale exception ${a.file} ${a.name}`).toMatchObject({ writes: true, asks: false });
    }
  });

  it("the scan would catch a new writer that forgot the guard", () => {
    const bad = actionFunctions(
      `"use server";\nexport async function sneaky(id: string) { await db.delete(tasks).where(eq(tasks.id, id)); }`,
      "x.ts",
    );
    expect(bad).toEqual([{ file: "x.ts", name: "sneaky", writes: true, asks: false }]);
    const good = actionFunctions(
      `"use server";\nexport async function ok(g: string) { await requireGardenAccess(g, "editContent"); await db.insert(t).values({}); }`,
      "y.ts",
    );
    expect(good[0]).toMatchObject({ writes: true, asks: true });
  });

  it("follows a helper in the same file: an action that delegates a write to an unguarded helper is caught", () => {
    const [a] = actionFunctions(
      `"use server";\nexport async function a(id: string) { return helper(id); }\nasync function helper(id: string) { await db.delete(t).where(eq(t.id, id)); }`,
      "z.ts",
    );
    expect(a).toMatchObject({ writes: true, asks: false });
    const [g] = actionFunctions(
      `"use server";\nexport async function a(g: string) { await requireGardenAccess(g, "editContent"); return helper(); }\nasync function helper() { await db.insert(t).values({}); }`,
      "z2.ts",
    );
    expect(g).toMatchObject({ writes: true, asks: true });
  });

  it("follows a helper imported from src/lib (here the real `syncLawn`, which deletes and inserts)", () => {
    const [a] = actionFunctions(
      `"use server";\nimport { syncLawn } from "@/lib/lawn-sync";\nexport async function a(tx: never, g: string) { return syncLawn(tx, g); }`,
      "src/actions/z3.ts",
      path.join(ROOT, "src/actions/z3.ts"),
    );
    expect(a).toMatchObject({ writes: true, asks: false });
  });
});
