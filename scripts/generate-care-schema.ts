/**
 * Regenerates data/care-rules/rules.schema.json from the Zod schema.
 * Run: npm run care:schema. A unit test fails when the committed file is stale.
 */
import { writeFileSync } from "node:fs";
import path from "node:path";
import { format, resolveConfig } from "prettier";
import { buildCareRulesJsonSchema, CARE_RULES_SCHEMA_PATH } from "../src/lib/care/json-schema";

async function main() {
  const target = path.resolve(process.cwd(), CARE_RULES_SCHEMA_PATH);
  const config = (await resolveConfig(target)) ?? {};
  const text = await format(JSON.stringify(buildCareRulesJsonSchema()), {
    ...config,
    plugins: [],
    parser: "json",
  });
  writeFileSync(target, text);
  console.log(`wrote ${CARE_RULES_SCHEMA_PATH}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
