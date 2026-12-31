import path from "node:path";
import ts from "typescript";

/**
 * Test support for AI-25 (#351): finds server-action inputs that look like they could carry the
 * user's provider key. Reads source only; nothing here is imported by the app.
 *
 * Built on a TypeScript program (not text matching), so it follows types across files. What counts
 * as an input name of a server action:
 *   - a parameter name, a destructured binding, and every property of the parameter's TYPE, wherever
 *     the type is declared (same file, another file, `z.infer<...>`), through unions, arrays and
 *     nested objects;
 *   - a secret-named property read from a parameter or from something assigned from it
 *     (`input.apiKey`, `input["apiKey"]`, `const { apiKey } = input`), which is how an `unknown` or
 *     `Record<string, unknown>` parameter gets at a field;
 *   - a key of a zod object schema, also added with `.extend`, `.safeExtend`, `.pick`, `.omit`;
 *   - a field read from FormData by name. A NON-literal name cannot be scanned; it is reported as
 *     `<computed>` and counts as a finding until allow-listed.
 * A server action is every exported function of a file that starts with a `"use server"` directive,
 * and any function whose body starts with that directive (an inline action in a page or a component).
 */

const SECRET_FLAT =
  /apikey|secret|token|authorization|authheader|authtoken|bearer|password|passwd|passphrase|credential|byok|privatekey|accesskey/;
/** Whole words (after splitting camelCase, snake_case and kebab-case) that mean "a secret". */
const SECRET_WORDS = new Set(["key", "keys", "auth", "pwd", "pass", "cred", "creds", "jwt"]);

/** What a name that cannot be read from the source (`formData.get(variable)`) is reported as. */
export const COMPUTED = "<computed>";

/** Splits `apiKey`, `api_key`, `API-KEY` and `HTTPAuth` into lower-case words. */
export function nameWords(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((w) => w.toLowerCase());
}

export function looksLikeSecretName(name: string): boolean {
  if (name === COMPUTED) return true;
  const flat = name.toLowerCase().replace(/[-_.\s]/g, "");
  if (SECRET_FLAT.test(flat)) return true;
  return nameWords(name).some((w) => SECRET_WORDS.has(w));
}

export interface InputName {
  /** The function the name belongs to, `<schema>` for a zod schema key, or `<formData>`. */
  fn: string;
  name: string;
}

const MAX_TYPE_DEPTH = 5;
const HELPER_CALLS = new Set([
  "extend",
  "safeExtend",
  "pick",
  "omit",
  "object",
  "strictObject",
  "looseObject",
]);

function hasUseServer(statements: readonly ts.Statement[] | undefined): boolean {
  return (statements ?? []).some(
    (s) =>
      ts.isExpressionStatement(s) &&
      ts.isStringLiteral(s.expression) &&
      s.expression.text === "use server",
  );
}

function isExported(node: ts.Node): boolean {
  return (
    ts.canHaveModifiers(node) &&
    (ts.getModifiers(node) ?? []).some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
  );
}

function bindingNames(name: ts.BindingName, out: string[]): void {
  if (ts.isIdentifier(name)) {
    out.push(name.text);
    return;
  }
  for (const el of name.elements) {
    if (ts.isOmittedExpression(el)) continue;
    const prop = el.propertyName;
    if (prop && (ts.isIdentifier(prop) || ts.isStringLiteral(prop))) out.push(prop.text);
    bindingNames(el.name, out);
  }
}

/** `x`, `x as T`, `x!`, `(x)`, `<T>x`  ->  `x`. */
function unwrap(expr: ts.Expression): ts.Expression {
  let e = expr;
  for (;;) {
    if (
      ts.isAsExpression(e) ||
      ts.isNonNullExpression(e) ||
      ts.isParenthesizedExpression(e) ||
      ts.isTypeAssertionExpression(e) ||
      ts.isSatisfiesExpression(e)
    )
      e = e.expression;
    else return e;
  }
}

export interface ScannerOptions {
  /** Real files to put in the program. */
  rootNames: string[];
  /** In-memory files (absolute-looking paths such as `/virtual/a.ts`), for the scanner's own tests. */
  virtual?: Record<string, string>;
  /** `tsconfig.json` whose compiler options (strict, paths, jsx) the program uses. */
  tsconfig: string;
}

export interface KeyScanner {
  /** Every input name of every server action in the file, plus the zod keys written in it. */
  inputNames(fileName: string): InputName[];
  /** The names in one file that look like a secret. */
  secretInputs(fileName: string): InputName[];
  /** Files in the program that contain a `"use server"` directive anywhere. */
  filesWithUseServer(): string[];
}

export function createKeyScanner(opts: ScannerOptions): KeyScanner {
  const cfg = ts.readConfigFile(opts.tsconfig, ts.sys.readFile);
  const parsed = ts.parseJsonConfigFileContent(cfg.config, ts.sys, path.dirname(opts.tsconfig));
  const options: ts.CompilerOptions = {
    ...parsed.options,
    noEmit: true,
    incremental: false,
    plugins: undefined,
    types: [],
  };
  const virtual = opts.virtual ?? {};
  const host = ts.createCompilerHost(options, true);
  const norm = (f: string) => f.split(path.sep).join("/");
  const realGetSourceFile = host.getSourceFile.bind(host);
  host.getSourceFile = (f, lang, onError, shouldCreate) =>
    norm(f) in virtual
      ? ts.createSourceFile(f, virtual[norm(f)], lang, true, ts.ScriptKind.TSX)
      : realGetSourceFile(f, lang, onError, shouldCreate);
  const realFileExists = host.fileExists.bind(host);
  host.fileExists = (f) => norm(f) in virtual || realFileExists(f);
  const realDirExists = host.directoryExists?.bind(host);
  host.directoryExists = (d) =>
    Object.keys(virtual).some((f) => f.startsWith(`${norm(d)}/`)) ||
    (realDirExists ? realDirExists(d) : true);
  const realReadFile = host.readFile.bind(host);
  host.readFile = (f) => virtual[norm(f)] ?? realReadFile(f);

  const program = ts.createProgram({
    rootNames: [...opts.rootNames, ...Object.keys(virtual)],
    options,
    host,
  });
  const checker = program.getTypeChecker();

  const userFile = (sf: ts.SourceFile) =>
    !program.isSourceFileDefaultLibrary(sf) && !sf.fileName.includes("node_modules");

  /** Property names of a type, through unions, arrays and nested objects; library members skipped. */
  function typeNames(type: ts.Type, depth: number, seen: Set<ts.Type>, out: string[]): void {
    if (depth > MAX_TYPE_DEPTH || seen.has(type)) return;
    seen.add(type);
    if (type.isUnionOrIntersection()) {
      for (const t of type.types) typeNames(t, depth + 1, seen, out);
      return;
    }
    if (checker.isArrayType(type) || checker.isTupleType(type)) {
      for (const t of checker.getTypeArguments(type as ts.TypeReference))
        typeNames(t, depth + 1, seen, out);
      return;
    }
    if (!(type.flags & ts.TypeFlags.Object)) return;
    for (const prop of checker.getPropertiesOfType(type)) {
      const decls = prop.declarations ?? [];
      if (decls.length === 0 || !decls.some((d) => userFile(d.getSourceFile()))) continue;
      const propType = checker.getTypeOfSymbol(prop);
      if (propType.getCallSignatures().length > 0) continue; // a method, not a field
      out.push(prop.name);
      typeNames(propType, depth + 1, seen, out);
    }
  }

  function inputNames(fileName: string): InputName[] {
    const sf = program.getSourceFile(fileName);
    if (!sf) throw new Error(`key-scan: ${fileName} is not in the program`);
    const fileIsActions = hasUseServer(sf.statements);
    const out: InputName[] = [];

    const addFunction = (label: string, fn: ts.SignatureDeclarationBase & { body?: ts.Node }) => {
      const add = (name: string) => out.push({ fn: label, name });
      const paramNames = new Set<string>();
      for (const p of fn.parameters) {
        const names: string[] = [];
        bindingNames(p.name, names);
        for (const n of names) paramNames.add(n);
        typeNames(checker.getTypeAtLocation(p), 0, new Set(), names);
        for (const n of names) add(n);
      }
      if (!fn.body) return;
      // Names a parameter's value is passed to: `const body = input as Record<string, unknown>`.
      const aliases = new Set(paramNames);
      const visitBody = (node: ts.Node) => {
        if (ts.isVariableDeclaration(node) && node.initializer) {
          const init = unwrap(node.initializer);
          if (ts.isIdentifier(init) && aliases.has(init.text)) {
            if (ts.isIdentifier(node.name)) aliases.add(node.name.text);
            else {
              const names: string[] = [];
              bindingNames(node.name, names);
              for (const n of names) add(n);
            }
          }
        }
        if (ts.isPropertyAccessExpression(node)) {
          const base = unwrap(node.expression);
          if (ts.isIdentifier(base) && aliases.has(base.text)) add(node.name.text);
        } else if (ts.isElementAccessExpression(node)) {
          const base = unwrap(node.expression);
          if (ts.isIdentifier(base) && aliases.has(base.text)) {
            const arg = node.argumentExpression;
            add(ts.isStringLiteralLike(arg) ? arg.text : COMPUTED);
          }
        }
        ts.forEachChild(node, visitBody);
      };
      visitBody(fn.body);
    };

    const visit = (node: ts.Node) => {
      if (ts.isFunctionDeclaration(node) && node.body) {
        const exported = fileIsActions && isExported(node);
        if (exported || hasUseServer(node.body.statements))
          addFunction(node.name?.text ?? "default", node);
      } else if (ts.isVariableStatement(node) && fileIsActions && isExported(node)) {
        for (const d of node.declarationList.declarations) {
          const init = d.initializer;
          if (init && (ts.isArrowFunction(init) || ts.isFunctionExpression(init)))
            addFunction(ts.isIdentifier(d.name) ? d.name.text : "anonymous", init);
        }
      } else if (
        (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) &&
        ts.isBlock(node.body) &&
        hasUseServer(node.body.statements)
      ) {
        addFunction("inlineAction", node);
      }
      // A zod schema: `z.object({...})`, `.extend({...})`, `.pick({...})` (also strict/loose/safeExtend/omit).
      if (
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        HELPER_CALLS.has(node.expression.name.text) &&
        node.arguments[0] &&
        ts.isObjectLiteralExpression(unwrap(node.arguments[0]))
      ) {
        for (const prop of (unwrap(node.arguments[0]) as ts.ObjectLiteralExpression).properties) {
          if (prop.name && (ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name)))
            out.push({ fn: "<schema>", name: prop.name.text });
        }
      }
      // A form field read by name: `formData.get("apiKey")`; a computed name cannot be checked.
      if (
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        /^(get|getAll|has)$/.test(node.expression.name.text) &&
        (/form|(^|\.)fd$/i.test(node.expression.expression.getText(sf)) ||
          checker.typeToString(checker.getTypeAtLocation(node.expression.expression)) ===
            "FormData") &&
        node.arguments[0]
      ) {
        const arg = node.arguments[0];
        out.push({ fn: "<formData>", name: ts.isStringLiteralLike(arg) ? arg.text : COMPUTED });
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
    // The same name found through several routes is one finding.
    const seen = new Set<string>();
    return out.filter((i) => {
      const k = `${i.fn}\u0000${i.name}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }

  return {
    inputNames,
    secretInputs: (fileName) => inputNames(fileName).filter((i) => looksLikeSecretName(i.name)),
    filesWithUseServer: () =>
      program
        .getSourceFiles()
        .filter((sf) => userFile(sf) && sf.text.includes("use server"))
        .map((sf) => norm(sf.fileName)),
  };
}
