import { getTranslations, setRequestLocale } from "next-intl/server";
import { AuthShell } from "@/components/auth/auth-shell";
import { isResetTokenUsable } from "@/lib/queries/reset-token";
import { Link } from "@/i18n/navigation";
import { ResetPasswordForm } from "@/components/auth/reset-password-form";

export default async function ResetPasswordPage({
  params,
}: {
  params: Promise<{ locale: string; token: string }>;
}) {
  const { locale, token } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("auth");
  const tErr = await getTranslations("errors");

  // Unknown, used and expired tokens all get the same state, and only a
  // boolean is read: nothing about the account is revealed. The reset action
  // still re-validates atomically on submit.
  if (!(await isResetTokenUsable(token))) {
    return (
      <AuthShell
        title={t("resetTitle")}
        footer={
          <Link
            href="/forgot-password"
            className="inline-flex min-h-11 items-center font-medium text-primary hover:underline"
          >
            {t("resetRequestNew")}
          </Link>
        }
      >
        <p role="alert" className="text-center text-balance text-muted-foreground">
          {tErr("resetLinkInvalid")}
        </p>
      </AuthShell>
    );
  }

  return (
    <AuthShell title={t("resetTitle")} subtitle={t("resetSubtitle")}>
      <ResetPasswordForm token={token} />
    </AuthShell>
  );
}
