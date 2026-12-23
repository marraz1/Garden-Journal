"use client";

import { useSearchParams } from "next/navigation";
import { usePathname, useRouter } from "@/i18n/navigation";
import {
  PENDING_ADD_PARAM,
  parsePendingAdd,
  withoutPendingAdd,
  type PendingAdd,
} from "@/lib/plan/pending-add";

/** Reads the object kind the Add sheet armed (`?add=<kind>`); see `pending-add.ts`. */
export function usePendingAdd(): { pending: PendingAdd | null; clear: () => void } {
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();

  const pending = parsePendingAdd(searchParams.get(PENDING_ADD_PARAM));

  return {
    pending,
    clear() {
      const rest = withoutPendingAdd(searchParams.toString());
      // Dropping the intent must not jump the page back to the top.
      router.replace(rest ? `${pathname}?${rest}` : pathname, { scroll: false });
    },
  };
}
