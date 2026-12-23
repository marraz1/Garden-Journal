import "server-only";
import { Resend } from "resend";

interface SendArgs {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Display name for the default sender; ignored when EMAIL_FROM is set. */
  senderName?: string;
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
  const from =
    process.env.EMAIL_FROM ?? `${senderName ?? "Garden Journal"} <onboarding@resend.dev>`;

  if (!apiKey) {
    console.warn(
      `[email] RESEND_API_KEY not set — not sending. To: ${to}\nSubject: ${subject}\n${text}`,
    );
    return false;
  }

  try {
    const resend = new Resend(apiKey);
    const { error } = await resend.emails.send({ from, to, subject, html, text });
    if (error) {
      console.error("[email] send failed", error);
      return false;
    }
    return true;
  } catch (error) {
    console.error("[email] send threw", error);
    return false;
  }
}
