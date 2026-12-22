import { newObjectSchema } from "@/lib/object-input";
export const createObjectInputShapeOk = (input: unknown) =>
  newObjectSchema.safeParse(input).success;
