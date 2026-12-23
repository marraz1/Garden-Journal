/**
 * Validates the garden name the user types. Pure: no React, no I/O. Same rules
 * as the server.
 */
import { gardenNameSchema } from "@/lib/garden-boundary";

export type GardenNameError = "required" | "tooLong";

/** Same rules as the server (`gardenNameSchema`); `null` means valid. */
export function validateGardenName(name: string): GardenNameError | null {
  const r = gardenNameSchema.safeParse(name);
  if (r.success) return null;
  return r.error.issues[0]?.message === "tooLong" ? "tooLong" : "required";
}
