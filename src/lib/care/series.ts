/**
 * Tag on `task.series_id` marking a task created from a care-plan proposal
 * (`care:<ruleId>@<plantId>`). Kept in its own module so `actions/tasks.ts`
 * can use it without pulling in the rule dataset.
 */
export const CARE_SERIES_PREFIX = "care:";
