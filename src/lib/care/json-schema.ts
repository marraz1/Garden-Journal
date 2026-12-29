import { z } from "zod";
import { speciesRuleFileCoreSchema } from "./schema";

export const CARE_RULES_SCHEMA_PATH = "data/care-rules/rules.schema.json";

/**
 * JSON Schema (draft 2020-12) for one species rule file, for editor
 * autocompletion and non-TS tooling. Input-side (`io: "input"`), so fields with
 * defaults are optional. Cross-field rules (unique ids, spraying safety,
 * window order, recurrence validity, group references) cannot be expressed in
 * JSON Schema; the Zod schema stays the source of truth.
 */
export function buildCareRulesJsonSchema(): Record<string, unknown> {
  const schema = z.toJSONSchema(speciesRuleFileCoreSchema, {
    io: "input",
    unrepresentable: "any",
    target: "draft-2020-12",
  });
  return {
    ...schema,
    $id: "https://garden-journal.local/care-rules/rules.schema.json",
    title: "Garden Care Agent species rule file",
  };
}
