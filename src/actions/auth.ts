"use server";

import { and, count, eq, gt, isNull, sql } from "drizzle-orm";
import { after } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { passwordResetTokens, users } from "@/db/schema";
import { signIn } from "@/lib/auth";
import {
  checkPasswordStrength,
  createResetToken,
  hashPassword,
  hashResetToken,
} from "@/lib/passwords";
import { sendEmail } from "@/lib/email";
import { passwordResetEmail, resolveEmailLocale } from "@/lib/email-templates";
import {
  forgotPasswordSchema,
  resetPasswordSchema,
  signInSchema,
  signUpSchema,
} from "@/lib/validation";
import { fail, ok, withAction, type ActionResult } from "@/lib/action-result";
import { localizedPath } from "@/i18n/paths";
import { resolveAppUrl } from "@/lib/app-url";
import { describeError } from "@/lib/safe-log";

const RESET_TOKEN_TTL_MS = 60 * 60 * 1000;

function fieldErrors(error: z.ZodError): Record<string, string[]> {
  return z.flattenError(error).fieldErrors as Record<string, string[]>;
}

export async function signUpWithPassword(input: unknown): Promise<ActionResult> {
  return withAction(async () => {
    const parsed = signUpSchema.safeParse(input);
    if (!parsed.success) return fail("required", fieldErrors(parsed.error));

    const { name, email, password } = parsed.data;

    const strength = checkPasswordStrength(password);
    if (!strength.ok) return fail(strength.error!, { password: [strength.error!] });

    const [existing] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    // Sign-up is one of the few places where disclosing that an address is
    // taken is unavoidable — the alternative is silently doing nothing.
    if (existing) return fail("emailTaken", { email: ["emailTaken"] });

    await db.insert(users).values({
      name: name || null,
      email,
      passwordHash: await hashPassword(password),
    });

    // signIn throws a redirect on success, which withAction re-throws.
    await signIn("credentials", { email, password, redirect: false });

    return ok();
  });
}

export async function signInWithPassword(input: unknown): Promise<ActionResult> {
  return withAction(async () => {
    const parsed = signInSchema.safeParse(input);
    if (!parsed.success) return fail("required", fieldErrors(parsed.error));

    try {
      await signIn("credentials", {
        email: parsed.data.email,
        password: parsed.data.password,
        redirect: false,
      });
    } catch (error) {
      // Auth.js signals a rejected credential by throwing; anything else is a
      // real failure and should surface as a generic error.
      if (error instanceof Error && error.name === "CredentialsSignin") {
        return fail("invalidCredentials");
      }
      if (error instanceof Error && /NEXT_REDIRECT/.test(error.message)) throw error;
      console.error("[auth] sign-in failed", describeError(error));
      return fail("invalidCredentials");
    }

    return ok();
  });
}

/**
 * Outstanding reset links allowed per account within the TTL window. Counted
 * from `created_at` (no schema change); excess requests are dropped silently so
 * the caller cannot tell a capped account from an unknown one.
 */
const RESET_TOKEN_MAX_PER_WINDOW = 3;

/**
 * The lookup, insert and email send. Runs after the response so that the time
 * the caller waits is identical for registered, unregistered and capped
 * addresses. Must never throw into the response and never logs the address or
 * token.
 */
async function processPasswordReset(email: string, localeInput: unknown): Promise<void> {
  try {
    const [user] = await db
      .select({ id: users.id, passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    // No account, or an OAuth-only account with no password to reset.
    if (!user?.passwordHash) return;

    // Never build the link from the request Host header (poisoning). Without a
    // trustworthy base URL, send nothing.
    const baseUrl = resolveAppUrl();
    if (!baseUrl) {
      console.error(
        "requestPasswordReset: no valid app URL (set NEXT_PUBLIC_APP_URL); reset email not sent",
      );
      return;
    }

    // Count and insert must be one atomic step per user: otherwise parallel
    // requests all read "under the cap" and each insert a token. The advisory
    // lock serialises them per user and is released at commit. The email goes
    // out only after the commit, and only if a token was really inserted.
    // Accepted trade-off: someone who knows an address can burn its cap and
    // delay the owner's next link by up to an hour; per-IP limiting is #268.
    const token = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${user.id}))`);
      const [recent] = await tx
        .select({ n: count() })
        .from(passwordResetTokens)
        .where(
          and(
            eq(passwordResetTokens.userId, user.id),
            gt(passwordResetTokens.createdAt, new Date(Date.now() - RESET_TOKEN_TTL_MS)),
          ),
        );
      if ((recent?.n ?? 0) >= RESET_TOKEN_MAX_PER_WINDOW) return null;

      const created = createResetToken();
      await tx.insert(passwordResetTokens).values({
        userId: user.id,
        tokenHash: created.tokenHash,
        expiresAt: new Date(Date.now() + RESET_TOKEN_TTL_MS),
      });
      return created.token;
    });
    if (!token) return;

    // Validated once: the same locale drives the link path and the email copy.
    const locale = resolveEmailLocale(localeInput);
    const resetUrl = `${baseUrl}${localizedPath(locale, `/reset-password/${token}`)}`;
    const { subject, html, text, senderName } = passwordResetEmail(resetUrl, locale);
    await sendEmail({ to: email, subject, html, text, senderName });
  } catch (error) {
    // Log the failure class only: the error may embed the address or token.
    console.error(
      "requestPasswordReset: background work failed",
      error instanceof Error ? error.name : "unknown",
    );
  }
}

/**
 * Always reports success, and does so before any account-dependent work runs.
 * Telling the caller whether an address is registered — by body or by latency —
 * would turn this form into an account-enumeration oracle.
 */
export async function requestPasswordReset(
  input: unknown,
  localeInput: unknown,
): Promise<ActionResult> {
  return withAction(async () => {
    const parsed = forgotPasswordSchema.safeParse(input);
    if (!parsed.success) return fail("required", fieldErrors(parsed.error));

    const { email } = parsed.data;
    after(() => processPasswordReset(email, localeInput));

    return ok();
  });
}

export async function resetPassword(input: unknown): Promise<ActionResult> {
  return withAction(async () => {
    const parsed = resetPasswordSchema.safeParse(input);
    if (!parsed.success) return fail("required", fieldErrors(parsed.error));

    const { token, password } = parsed.data;

    const strength = checkPasswordStrength(password);
    if (!strength.ok) return fail(strength.error!, { password: [strength.error!] });

    const tokenHash = hashResetToken(token);
    const passwordHash = await hashPassword(password);

    const updatedUserId = await db.transaction(async (tx) => {
      // Consume the token and learn its owner in one statement: of two parallel
      // redemptions the second finds used_at already set and gets no row.
      const [row] = await tx
        .update(passwordResetTokens)
        .set({ usedAt: new Date() })
        .where(
          and(
            eq(passwordResetTokens.tokenHash, tokenHash),
            isNull(passwordResetTokens.usedAt),
            gt(passwordResetTokens.expiresAt, sql`now()`),
          ),
        )
        .returning({ userId: passwordResetTokens.userId });

      if (!row) return null;

      await tx.update(users).set({ passwordHash }).where(eq(users.id, row.userId));

      // Any other outstanding link for this account is now void.
      await tx
        .update(passwordResetTokens)
        .set({ usedAt: new Date() })
        .where(and(eq(passwordResetTokens.userId, row.userId), isNull(passwordResetTokens.usedAt)));

      return row.userId;
    });

    if (!updatedUserId) return fail("resetLinkInvalid");

    return ok();
  });
}
