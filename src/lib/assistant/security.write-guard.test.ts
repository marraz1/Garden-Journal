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

/** Exported functions of every `"use server"` module under src/actions, with what their body does. */
export function actionFunctions(source: string, file: string): Fn[] {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const isActions = sf.statements.some(
    (s) =>
      ts.isExpressionStatement(s) &&
      ts.isStringLiteral(s.expression) &&
      s.expression.text === "use server",
  );
  if (!isActions) return [];
  const out: Fn[] = [];
  const exported = (n: ts.Node) =>
    ts.canHaveModifiers(n) &&
    (ts.getModifiers(n) ?? []).some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
  const add = (name: string, body: ts.Node | undefined) => {
    if (!body) return;
    const text = body.getText(sf);
    out.push({ file, name, writes: WRITES.test(text), asks: ASKS_WHO.test(text) });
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
const fns = files.flatMap((f) => actionFunctions(readFileSync(path.join(ROOT, f), "utf8"), f));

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
});
