import type { MemberRole } from "@/db/schema";
import { can } from "@/lib/permissions";

/**
 * Suggested first questions for a new chat (AI-11, R3.2). Pure: the facts come from
 * `getAssistantSuggestionFacts`, the wording from `assistant.suggest.items.<id>` in the catalogs.
 */

/** The few facts the choice depends on. Nothing here is sent to the model. */
export interface SuggestionFacts {
  gardenName: string;
  overdueTasks: number;
  /** A few plants of the garden, in a stable order; names as the catalog or the user wrote them. */
  plants: readonly { name: string | null; nameEn: string | null }[];
  plantCount: number;
}

export const MAX_SUGGESTIONS = 4;

export type SuggestionId =
  | "overdue"
  | "plantCare"
  | "planSeason"
  | "whatToPlant"
  | "upcoming"
  | "addPlant"
  | "nextYear"
  | "careRules"
  | "summary";

interface Entry {
  id: SuggestionId;
  /** Changes the garden (the assistant would offer to save work); hidden from a viewer. */
  write: boolean;
  /** `plants`: garden has a plant. `none`: garden has no plants. */
  needs?: "overdue" | "plant" | "plants" | "none";
}

/** Order is the priority: the first four that apply are shown. */
const CATALOG: readonly Entry[] = [
  { id: "overdue", write: false, needs: "overdue" },
  { id: "plantCare", write: false, needs: "plant" },
  { id: "planSeason", write: true, needs: "plants" },
  { id: "whatToPlant", write: false, needs: "none" },
  { id: "upcoming", write: false },
  { id: "addPlant", write: true },
  { id: "nextYear", write: false, needs: "none" },
  { id: "careRules", write: false },
  { id: "summary", write: false, needs: "plants" },
];

export interface Suggestion {
  id: SuggestionId;
  /** Present for `plantCare`: the plant's name, used as given. */
  plant?: string;
}

/** The first plant that has a usable name in the app language (English falls back to the stored name). */
export function pickSuggestionPlant(
  plants: SuggestionFacts["plants"],
  locale: "lt" | "en",
): string | null {
  for (const p of plants) {
    const name = (locale === "en" ? (p.nameEn ?? p.name) : p.name)?.trim();
    if (name) return name;
  }
  return null;
}

/**
 * Up to four suggestions that fit the garden and the role. `facts` null (loading failed) gives
 * the generic set: questions that need no knowledge of the garden. A missing role counts as viewer.
 */
export function selectSuggestions(
  facts: SuggestionFacts | null,
  role: MemberRole | null,
  locale: "lt" | "en",
): Suggestion[] {
  const canWrite = role !== null && can(role, "editContent");
  const plant = facts ? pickSuggestionPlant(facts.plants, locale) : null;
  const hasPlants = facts ? facts.plantCount > 0 : false;
  const out: Suggestion[] = [];
  for (const entry of CATALOG) {
    if (out.length >= MAX_SUGGESTIONS) break;
    if (entry.write && !canWrite) continue;
    if (entry.needs === "overdue" && !(facts && facts.overdueTasks > 0)) continue;
    if (entry.needs === "plant" && plant === null) continue;
    if (entry.needs === "plants" && !hasPlants) continue;
    if (entry.needs === "none" && hasPlants) continue;
    out.push(entry.id === "plantCare" && plant ? { id: entry.id, plant } : { id: entry.id });
  }
  return out;
}
