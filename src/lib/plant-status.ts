export type PlantStatus = "planned" | "planted" | "harvesting" | "removed";

/** Catalog keys under `plants.*` for each status; never render the raw enum. */
export const PLANT_STATUS_KEYS = {
  planned: "statusPlanned",
  planted: "statusPlanted",
  harvesting: "statusHarvesting",
  removed: "statusRemoved",
} as const satisfies Record<PlantStatus, string>;
