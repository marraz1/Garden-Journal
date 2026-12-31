import ts from "typescript";

/**
 * Test support for AI-25 (#351): finds server-action inputs that look like they could carry the
 * user's provider key. Reads source text only; nothing here is imported by the app.
 *
 * What counts as an input name: a parameter name, a destructured binding, a member of an inline
 * object type or of a type/interface declared in the same file (followed, depth-limited), and a
 * key of a zod object schema written in the file. What counts as a server action: every exported
 * function of a file that starts with a `"use server"` directive, and any function whose body
 * starts with that directive (an inline action in a page).
 */

/** Names that mean "a secret". Compared after lower-casing and removing `-`, `_` and `.`. */
const SECRET_NAME =
  /apikey|secret|token|authorization|bearer|password|passwd|credential|byok|privatekey|accesskey|key$|^pass$/;

export function looksLikeSecretName(name: string): boolean {
  const flat = name.toLowerCase().replace(/[-_.\s]/g, "");
  return SECRET_NAME.test(flat);
}

export interface InputName {
  /** The function the name belongs to, or `<schema>` for a zod schema key. */
  fn: string;
  name: string;
}

const MAX_DEPTH = 4;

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

/** Property names of an object type, following same-file type names a few levels deep. */
function typeMembers(
  type: ts.TypeNode | undefined,
  declared: Map<string, ts.Node>,
  seen: Set<string>,
  depth: number,
  out: string[],
): void {
  if (!type || depth > MAX_DEPTH) return;
  if (ts.isTypeLiteralNode(type)) {
    for (const m of type.members) {
      if (m.name && (ts.isIdentifier(m.name) || ts.isStringLiteral(m.name))) out.push(m.name.text);
      if (ts.isPropertySignature(m)) typeMembers(m.type, declared, seen, depth + 1, out);
    }
  } else if (ts.isTypeReferenceNode(type) && ts.isIdentifier(type.typeName)) {
    const name = type.typeName.text;
    const decl = declared.get(name);
    if (decl && !seen.has(name)) {
      seen.add(name);
      if (ts.isInterfaceDeclaration(decl)) {
        for (const m of decl.members) {
          if (m.name && (ts.isIdentifier(m.name) || ts.isStringLiteral(m.name)))
            out.push(m.name.text);
          if (ts.isPropertySignature(m)) typeMembers(m.type, declared, seen, depth + 1, out);
        }
      } else if (ts.isTypeAliasDeclaration(decl)) {
        typeMembers(decl.type, declared, seen, depth + 1, out);
      }
    }
    for (const arg of type.typeArguments ?? []) typeMembers(arg, declared, seen, depth + 1, out);
  } else if (ts.isUnionTypeNode(type) || ts.isIntersectionTypeNode(type)) {
    for (const t of type.types) typeMembers(t, declared, seen, depth + 1, out);
  } else if (ts.isArrayTypeNode(type)) {
    typeMembers(type.elementType, declared, seen, depth + 1, out);
  }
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

/** Every input name of every server action in one source file, plus the zod keys written in it. */
export function inputNames(source: string, fileName = "file.ts"): InputName[] {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const fileIsActions = hasUseServer(sf.statements);
  const declared = new Map<string, ts.Node>();
  for (const s of sf.statements) {
    if (ts.isInterfaceDeclaration(s) || ts.isTypeAliasDeclaration(s)) declared.set(s.name.text, s);
  }

  const out: InputName[] = [];
  const addFunction = (label: string, fn: ts.SignatureDeclarationBase) => {
    for (const p of fn.parameters) {
      const names: string[] = [];
      bindingNames(p.name, names);
      typeMembers(p.type, declared, new Set(), 0, names);
      for (const name of names) out.push({ fn: label, name });
    }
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
    // A zod object schema: `z.object({ a: ..., b: ... })` (also strictObject / looseObject).
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      /^(object|strictObject|looseObject)$/.test(node.expression.name.text) &&
      node.arguments[0] &&
      ts.isObjectLiteralExpression(node.arguments[0])
    ) {
      for (const prop of node.arguments[0].properties) {
        if (prop.name && (ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name)))
          out.push({ fn: "<schema>", name: prop.name.text });
      }
    }
    // A form field read by name: `formData.get("apiKey")`. Form actions take FormData, so their
    // inputs are these string literals, not parameters.
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      /^(get|getAll|has)$/.test(node.expression.name.text) &&
      /form|(^|\.)fd$|data$/i.test(node.expression.expression.getText(sf)) &&
      node.arguments[0] &&
      ts.isStringLiteralLike(node.arguments[0])
    ) {
      out.push({ fn: "<formData>", name: node.arguments[0].text });
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

/** The names in one file that look like a secret. */
export function secretInputs(source: string, fileName?: string): InputName[] {
  return inputNames(source, fileName).filter((i) => looksLikeSecretName(i.name));
}
