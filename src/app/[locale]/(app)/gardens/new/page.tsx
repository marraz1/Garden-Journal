import { redirect } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { NewImageGardenWizard } from "@/components/image-wizard/new-image-garden-wizard";
import { localizedPath } from "@/i18n/paths";
import { auth } from "@/lib/auth";

/**
 * New garden from an uploaded picture. It needs no Google Maps key: nothing
 * here reads the maps config. The user id only builds the upload path.
 */
export default async function NewGardenPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);

  const session = await auth();
  if (!session?.user?.id) redirect(localizedPath(locale, "/sign-in"));

  return <NewImageGardenWizard userId={session.user.id} />;
}
