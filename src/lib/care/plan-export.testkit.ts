import {
  PLAN_EXPORT_FORMAT,
  PLAN_EXPORT_VERSION,
  planChecksum,
  type PlanExportTask,
} from "./plan-export";

export const task = (over: Partial<PlanExportTask> = {}): PlanExportTask => ({
  title: "Prune apple trees",
  dueDate: "2027-03-10",
  type: "pruning",
  notes: "Why.\n\nSource: RHS, 2025-01-01",
  recurrence: null,
  recurrenceEndsAt: null,
  ruleId: "apple.prune",
  plant: { name: "Apple", variety: "Antonovka" },
  sources: [{ title: "RHS", url: "https://example.org/apple" }],
  ...over,
});

/** A valid file text; `mutate` edits the body BEFORE the checksum is computed. */
export async function fileText(
  tasks: PlanExportTask[] = [task()],
  mutate: (doc: Record<string, unknown>) => void = () => {},
  keepChecksum = false,
): Promise<string> {
  const doc: Record<string, unknown> = {
    format: PLAN_EXPORT_FORMAT,
    schemaVersion: PLAN_EXPORT_VERSION,
    generatedAt: "2026-12-30T10:00:00.000Z",
    locale: "en",
    tasks,
  };
  const good = await planChecksum(doc);
  mutate(doc);
  doc.checksum = keepChecksum ? good : await planChecksum(doc);
  return JSON.stringify(doc);
}
