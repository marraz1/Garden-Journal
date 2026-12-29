import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Design canvas snapshot and its generator scripts — not app code.
    "design/**",
    // Vendored third-party agent runtime/skill code and generated bundles (see agent/README.md).
    "agent/vendor/**",
    "public/agent/**",
  ]),
]);

export default eslintConfig;
