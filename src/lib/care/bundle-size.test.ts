import { describe, expect, it } from "vitest";
import { BUDGET_BYTES, measureAgentBundle } from "../../../scripts/measure-agent-bundle.mjs";

// AW-37: the browser bundle of the shared care code must stay under the JS budget.
// Regression guard: importing `{ z }` from "zod" (instead of `* as z`) defeats tree-shaking
// and drags every zod locale in (~510 kB).
describe("agent bundle size", () => {
  it("stays under the raw minified budget", async () => {
    const m = (await measureAgentBundle()) as { raw: number; gzip: number };
    expect(m.raw).toBeLessThan(BUDGET_BYTES as number);
  }, 30_000);
});
