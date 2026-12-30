import {
  Droplets,
  Flower2,
  Leaf,
  type LucideIcon,
  Scissors,
  Shovel,
  Sprout,
  SprayCan,
  Wheat,
  Wrench,
} from "lucide-react";
import type { TaskType } from "@/db/schema";

/**
 * Task types in picker order. `satisfies` plus the Record below make adding a
 * value to the `task_type` enum a compile error until it is listed here.
 */
export const TASK_TYPES = [
  "watering",
  "fertilizing",
  "spraying",
  "sowing",
  "planting",
  "weeding",
  "pruning",
  "harvest",
  "other",
] as const satisfies readonly TaskType[];

export const TASK_TYPE_ICONS: Record<TaskType, LucideIcon> = {
  watering: Droplets,
  fertilizing: Flower2,
  spraying: SprayCan,
  sowing: Sprout,
  planting: Shovel,
  weeding: Leaf,
  pruning: Scissors,
  harvest: Wheat,
  other: Wrench,
};
