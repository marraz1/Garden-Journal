import { describe, expect, it } from "vitest";
import en from "../../../messages/en.json";
import lt from "../../../messages/lt.json";
import { ASSISTANT_TOOLS } from "./tools";

// A step is shown as a sentence from the catalogs, not from the tool's name. Every tool in the
// registry needs its sentences before the story that ships it can turn the flag on.
const STATUSES = ["running", "done", "failed", "stopped"] as const;
const catalogs = { en, lt } as const;

describe("progress step sentences", () => {
  for (const [locale, catalog] of Object.entries(catalogs)) {
    const steps = catalog.assistant.step as unknown as {
      tools: Record<string, Record<string, string>>;
      generic: Record<string, string>;
    };

    it(`${locale}: every registry tool has all four sentences`, () => {
      for (const tool of ASSISTANT_TOOLS.filter((t) => t.implemented)) {
        for (const status of STATUSES) {
          expect(steps.tools[tool.name]?.[status], `${tool.name}.${status}`).toBeTruthy();
        }
      }
    });

    it(`${locale}: the generic sentences exist, and no sentence shows a tool name or JSON`, () => {
      for (const status of STATUSES) expect(steps.generic[status]).toBeTruthy();
      const all = [
        ...Object.values(steps.generic),
        ...Object.values(steps.tools).flatMap(Object.values),
      ];
      for (const sentence of all) expect(sentence).not.toMatch(/website_|_|[{}]/);
    });

    it(`${locale}: only registry tools have a sentence (no typo that never shows)`, () => {
      const names = new Set(ASSISTANT_TOOLS.map((t) => t.name));
      for (const name of Object.keys(steps.tools)) expect(names.has(name), name).toBe(true);
    });
  }

  it("the Lithuanian and English catalogs have the same keys", () => {
    const keys = (v: unknown, p = ""): string[] =>
      v && typeof v === "object"
        ? Object.entries(v).flatMap(([k, x]) => keys(x, `${p}${k}.`))
        : [p];
    expect(keys(lt.assistant).sort()).toEqual(keys(en.assistant).sort());
  });
});
