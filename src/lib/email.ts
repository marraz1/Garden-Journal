import "server-only";
import { Resend } from "resend";
import { describeError } from "@/lib/safe-log";

interface SendArgs {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Display name for the default sender; ignored when EMAIL_FROM is set. */
  senderName?: string;
}

const DEFAULT_SENDER_NAME = "Garden Journal";
const DEFAULT_SENDER_ADDRESS = "onboarding@resend.dev";

/**
 * Builds `"Display Name" <address>` as an RFC 5322 quoted-string so characters
 * such as `,` `<` `"` in the (catalog-supplied) name cannot break or inject into
 * the header. Backslash and double quote are escaped; CR/LF are folded to a space
 * to rule out header injection. Non-ASCII is passed through untouched.
 */
export function buildFromHeader(senderName?: string): string {
  const name = (senderName ?? DEFAULT_SENDER_NAME)
    .replace(/[\r\n]+/g, " ")
    .replace(/[\\"]/g, "\\$&")
    .trim();
  return `"${name || DEFAULT_SENDER_NAME}" <${DEFAULT_SENDER_ADDRESS}>`;
}

/**
 * Sends through Resend when RESEND_API_KEY is configured. Without it — local
 * development, or before the email provider is set up — the message is logged
 * instead so the reset link is still reachable. Never throws: a failing mailer
 * must not turn "we sent you a link" into a 500 that also reveals whether the
 * address exists.
 */
export async function sendEmail({
  to,
  subject,
  html,
  text,
  senderName,
}: SendArgs): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM || buildFromHeader(senderName);

  if (!apiKey) {
    if (process.env.NODE_ENV === "production") {
      // The body carries a live password-reset link; production logs are
      // retained and widely readable, so record only that a send was skipped.
      console.warn("[email] RESEND_API_KEY not set — email skipped");
    } else {
      console.warn(
        `[email] RESEND_API_KEY not set — not sending. To: ${to}\nSubject: ${subject}\n${text}`,
      );
    }
    return false;
  }

  try {
    const resend = new Resend(apiKey);
    const { error } = await resend.emails.send({ from, to, subject, html, text });
    if (error) {
      // Resend's message can echo the recipient; log only name and status.
      console.error(
        "[email] send failed",
        `name=${error.name} status=${error.statusCode ?? "n/a"}`,
      );
      return false;
    }
    return true;
  } catch (error) {
    console.error("[email] send threw", describeError(error));
    return false;
  }
}
