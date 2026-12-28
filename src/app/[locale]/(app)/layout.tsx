import { redirect } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { auth } from "@/lib/auth";
import { getActiveGarden, listGardensForUser } from "@/lib/gardens";
import { ForbiddenError } from "@/lib/guards";
import { getGarden } from "@/lib/queries/members";
import { hasPlanSurface } from "@/lib/plan/image-garden";
import { AppShell } from "@/components/shell/app-shell";
import { localizedPath } from "@/i18n/paths";

export default async function AppLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const session = await auth();
  if (!session?.user?.id) redirect(localizedPath(locale, "/sign-in"));

  const [gardens, activeGarden] = await Promise.all([
    listGardensForUser(session.user.id),
    getActiveGarden(),
  ]);

  // V2 = exactly when the plan shows the V2 surface (same resolver as the plan page); the add sheet falls back to the legacy menu otherwise.
  // getGarden guards itself; losing membership mid-request just means "no V2 garden" here.
  const garden = activeGarden
    ? await getGarden(activeGarden.id).catch((error: unknown) => {
        if (error instanceof ForbiddenError) return null;
        throw error;
      })
    : null;
  const activeIsV2 = garden ? hasPlanSurface(garden) : false;

  return (
    <AppShell
      user={{ name: session.user.name, email: session.user.email, image: session.user.image }}
      gardens={gardens}
      activeGardenId={activeGarden?.id ?? null}
      activeRole={activeGarden?.role ?? null}
      activeIsV2={activeIsV2}
    >
      {children}
    </AppShell>
  );
}
