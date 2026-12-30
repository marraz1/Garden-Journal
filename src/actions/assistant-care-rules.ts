"use server";

import { fail, ok, withAction, type ActionResult } from "@/lib/action-result";
import { requireUser } from "@/lib/guards";
import { getCareDataset } from "@/lib/care/app-plan";
import {
  careRulesInputSchema,
  listCareRules,
  type AssistantLocale,
  type CareRulesResult,
} from "@/lib/assistant/care-rules";

/**
 * Backs the assistant tool `list_care_rules` (AI-09). The rules are static repo data, not garden
 * data, so there is no garden id and no `requireGardenAccess`; the tool is still only for signed-in
 * users, so it requires a session. `locale` is the app locale; anything but `en` answers in Lithuanian.
 */
export async function listCareRulesForAssistant(
  input: unknown,
  locale?: string,
): Promise<ActionResult<CareRulesResult>> {
  return withAction(async () => {
    await requireUser();
    const parsed = careRulesInputSchema.safeParse(input ?? {});
    if (!parsed.success) return fail("careRulesInputInvalid");
    const lang: AssistantLocale = locale === "en" ? "en" : "lt";
    return ok(listCareRules(getCareDataset().ruleSet, parsed.data, lang));
  });
}
