import "server-only";
import { and, eq, gt, isNull } from "drizzle-orm";
import { db } from "@/db";
import { passwordResetTokens } from "@/db/schema";
import { hashResetToken } from "@/lib/passwords";

/**
 * Whether a reset link can still be used. Returns only a boolean — never the
 * account — so the reset page can show "invalid link" on load without telling
 * the visitor anything about who the token belonged to. Tokens are 256-bit
 * random values, so liveness cannot be probed by guessing. The reset action
 * re-checks atomically; this is purely for the page state.
 */
export async function isResetTokenUsable(token: string): Promise<boolean> {
  const [row] = await db
    .select({ id: passwordResetTokens.id })
    .from(passwordResetTokens)
    .where(
      and(
        eq(passwordResetTokens.tokenHash, hashResetToken(token)),
        isNull(passwordResetTokens.usedAt),
        gt(passwordResetTokens.expiresAt, new Date()),
      ),
    )
    .limit(1);
  return Boolean(row);
}
