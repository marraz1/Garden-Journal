import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import lt from "../../messages/lt.json";

type Tree = { [key: string]: string | Tree };

function flatten(tree: Tree, prefix = ""): Map<string, string> {
  const out = new Map<string, string>();
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") out.set(path, value);
    else for (const [k, v] of flatten(value, path)) out.set(k, v);
  }
  return out;
}

/**
 * ICU argument names of a message: only top-level `{name}` / `{name, plural, ...}`
 * openers. Branch bodies such as `{one {# object}}` are skipped on purpose, since
 * `plural` categories legitimately differ between Lithuanian (one/few/other) and
 * English (one/other).
 */
function placeholders(message: string): string[] {
  const names = new Set<string>();
  let depth = 0;
  for (let i = 0; i < message.length; i++) {
    const ch = message[i];
    if (ch === "{") {
      if (depth === 0) {
        const m = /^\{\s*([A-Za-z_][\w]*)\s*[,}]/.exec(message.slice(i));
        if (m) names.add(m[1]);
      }
      depth++;
    } else if (ch === "}") {
      depth = Math.max(0, depth - 1);
    }
  }
  return [...names].sort();
}

const ltFlat = flatten(lt as Tree);
const enFlat = flatten(en as Tree);

describe("message catalog parity (lt <-> en)", () => {
  it("has exactly the same keys in both catalogs", () => {
    const onlyLt = [...ltFlat.keys()].filter((k) => !enFlat.has(k));
    const onlyEn = [...enFlat.keys()].filter((k) => !ltFlat.has(k));
    expect({ onlyLt, onlyEn }).toEqual({ onlyLt: [], onlyEn: [] });
  });

  it("uses the same placeholder names in every pair", () => {
    const mismatches: string[] = [];
    for (const [key, ltMessage] of ltFlat) {
      const enMessage = enFlat.get(key);
      if (enMessage === undefined) continue;
      const a = placeholders(ltMessage).join(",");
      const b = placeholders(enMessage).join(",");
      if (a !== b) mismatches.push(`${key}: lt{${a}} en{${b}}`);
    }
    expect(mismatches).toEqual([]);
  });

  it("has no empty messages", () => {
    const empty = [...ltFlat, ...enFlat].filter(([, v]) => v.trim() === "").map(([k]) => k);
    expect(empty).toEqual([]);
  });

  it("defines the V2 map and boundary errors", () => {
    for (const key of [
      "errors.boundaryInvalid",
      "errors.boundaryTooSmall",
      "errors.mapUnavailable",
      "errors.addressNotFound",
    ]) {
      expect(ltFlat.has(key), `lt ${key}`).toBe(true);
      expect(enFlat.has(key), `en ${key}`).toBe(true);
    }
  });

  it("extracts placeholders correctly", () => {
    expect(placeholders("{count, plural, one {# a} other {# b}}")).toEqual(["count"]);
    expect(placeholders("Hi {name}, {role, select, viewer {x} other {y}}")).toEqual([
      "name",
      "role",
    ]);
  });
});
