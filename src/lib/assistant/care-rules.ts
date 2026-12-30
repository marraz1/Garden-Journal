import { z } from "zod";
import { ruleAppliesToGroup } from "@/lib/care/rules";
import {
  CARE_SPECIES,
  CARE_TASK_TYPES,
  SAFE_ID,
  SPRAYING_LABEL_NOTICE,
  type CareRuleSet,
  type CareTaskType,
} from "@/lib/care/schema";

/**
 * The assistant's `list_care_rules` tool (AI-09, #335). Pure: it filters the rule set it is given
 * (the caller passes `getCareDataset().ruleSet`, never a copy) and shapes the result for the model.
 *
 * Every rule returned carries its source. Spraying rules carry `SPRAYING_LABEL_NOTICE`, taken from
 * the schema constant so the text cannot drift. Nothing here names a product or a dose: the
 * dataset has none and this module adds none.
 */

export type AssistantLocale = "lt" | "en";

/** Rules returned per call. The model is told when more matched, so it can narrow the question. */
export const MAX_CARE_RULES = 25;

export const careRulesInputSchema = z.strictObject({
  species: z.enum(CARE_SPECIES).optional(),
  /** A variety group id such as "early"; rules for every group (`*`) match too. */
  varietyGroup: z.string().regex(SAFE_ID).optional(),
  taskType: z.enum(CARE_TASK_TYPES).optional(),
  /** 1-12; matches rules whose window touches that month. */
  month: z.number().int().min(1).max(12).optional(),
});
export type CareRulesInput = z.infer<typeof careRulesInputSchema>;

export interface CareRuleAnswer {
  id: string;
  species: string;
  speciesName: string;
  taskType: CareTaskType;
  /** MM-DD, as in the dataset. */
  window: { from: string; to: string };
  title: string;
  reason: string;
  source: { title: string; url: string; retrieved: string };
  /** Present on every spraying rule, in the requested language. */
  labelNotice: string | null;
}

export interface CareRulesResult {
  /** False when no rule matches. The assistant must then say there is no rule. */
  found: boolean;
  /** Matching rules before the cap. */
  total: number;
  truncated: boolean;
  rules: CareRuleAnswer[];
}

export function listCareRules(
  ruleSet: CareRuleSet,
  input: CareRulesInput,
  locale: AssistantLocale,
): CareRulesResult {
  const matches: CareRuleAnswer[] = [];
  for (const file of ruleSet) {
    if (input.species && file.species !== input.species) continue;
    for (const rule of file.rules) {
      if (input.taskType && rule.taskType !== input.taskType) continue;
      if (input.varietyGroup && !ruleAppliesToGroup(rule, input.varietyGroup)) continue;
      if (input.month !== undefined) {
        const from = Number(rule.window.from.slice(0, 2));
        const to = Number(rule.window.to.slice(0, 2));
        if (input.month < from || input.month > to) continue;
      }
      matches.push({
        id: rule.id,
        species: file.species,
        speciesName: file.names[locale],
        taskType: rule.taskType,
        window: { from: rule.window.from, to: rule.window.to },
        title: rule.title[locale],
        reason: rule.reason[locale],
        source: {
          title: rule.source.title,
          url: rule.source.url,
          retrieved: rule.source.retrieved,
        },
        labelNotice: rule.taskType === "spraying" ? SPRAYING_LABEL_NOTICE[locale] : null,
      });
    }
  }
  return {
    found: matches.length > 0,
    total: matches.length,
    truncated: matches.length > MAX_CARE_RULES,
    rules: matches.slice(0, MAX_CARE_RULES),
  };
}
