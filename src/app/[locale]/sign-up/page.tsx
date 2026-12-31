import { redirect } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { auth } from "@/lib/auth";
import { AuthShell } from "@/components/auth/auth-shell";
import { SignUpForm } from "@/components/auth/sign-up-form";
import { AgentDemoLink } from "@/components/agent-demo-link";
import { Link } from "@/i18n/navigation";
import { localizedPath } from "@/i18n/paths";
import { safeCallbackPath } from "@/lib/safe-callback";

export default async function SignUpPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ callbackUrl?: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const session = await auth();
  if (session?.user) redirect(localizedPath(locale, "/"));

  const { callbackUrl } = await searchParams;
  const target = safeCallbackPath(callbackUrl);
  const t = await getTranslations("auth");

  return (
    <AuthShell
      title={t("signUpTitle")}
      subtitle={t("signUpSubtitle")}
      footer={
        <>
          {t("haveAccount")}{" "}
          <Link
            href="/sign-in"
            className="inline-flex min-h-11 items-center font-medium text-primary hover:underline"
          >
            {t("signIn")}
          </Link>
        </>
      }
    >
      <SignUpForm callbackUrl={target} />

      <AgentDemoLink />
    </AuthShell>
  );
}
