import { hasLocale } from "next-intl";
import en from "../../messages/en.json";
import lt from "../../messages/lt.json";
import { routing, type Locale } from "@/i18n/routing";

const catalogs = { lt, en } satisfies Record<Locale, unknown>;

/**
 * The locale arrives from the client (the page the form was submitted from), so
 * it is untrusted. Anything outside `routing.locales` falls back to the default
 * rather than reaching the template or the reset URL.
 */
export function resolveEmailLocale(input: unknown): Locale {
  return hasLocale(routing.locales, input) ? input : routing.defaultLocale;
}

/** Plain, single-column HTML — renders predictably in every mail client. */
export function passwordResetEmail(resetUrl: string, localeInput: unknown) {
  const locale = resolveEmailLocale(localeInput);
  const c = catalogs[locale].email;

  const html = `<!doctype html>
<html lang="${locale}">
  <body style="margin:0;padding:24px;background:#faf8f3;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#2b2a26">
    <div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:16px;padding:32px">
      <h1 style="margin:0 0 16px;font-size:20px">${c.passwordResetHeading}</h1>
      <p style="margin:0 0 24px;font-size:16px;line-height:1.5">${c.passwordResetBody}</p>
      <a href="${resetUrl}" style="display:inline-block;background:#4a6b4a;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:12px;font-size:16px;font-weight:600">${c.passwordResetButton}</a>
      <p style="margin:24px 0 0;font-size:14px;line-height:1.5;color:#6b6a63">${c.passwordResetIgnore}</p>
      <p style="margin:16px 0 0;font-size:12px;word-break:break-all;color:#6b6a63">${resetUrl}</p>
    </div>
  </body>
</html>`;

  const text = `${c.passwordResetHeading}\n\n${c.passwordResetBody}\n\n${resetUrl}\n\n${c.passwordResetIgnore}`;

  return { locale, subject: c.passwordResetSubject, senderName: c.senderName, html, text };
}
