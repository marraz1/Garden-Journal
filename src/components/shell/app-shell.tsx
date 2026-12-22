"use client";

import { useState } from "react";
import type { MemberRole } from "@/db/schema";
import { usePathname } from "@/i18n/navigation";
import { resolveAddSheetMode } from "@/lib/add-sheet";
import type { GardenSummary } from "@/lib/gardens";
import { AddSheet } from "./add-sheet";
import { BottomNav } from "./bottom-nav";
import { GardenSwitcher } from "./garden-switcher";
import { ProfileMenu } from "./profile-menu";
import { SideNav } from "./side-nav";

interface AppShellProps {
  user: { name?: string | null; email?: string | null; image?: string | null };
  gardens: GardenSummary[];
  activeGardenId: string | null;
  /** The viewer's role in the active garden; null when there is none. */
  activeRole: MemberRole | null;
  /** True for V2 gardens (drawn boundary); V1 keeps the legacy add menu. */
  activeHasMap: boolean;
  children: React.ReactNode;
}

export function AppShell({
  user,
  gardens,
  activeGardenId,
  activeRole,
  activeHasMap,
  children,
}: AppShellProps) {
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const pathname = usePathname();
  const addMode = resolveAddSheetMode({ role: activeRole, hasMap: activeHasMap, pathname });
  const canAdd = addMode !== "hidden";

  return (
    <div className="flex min-h-dvh">
      <SideNav canAdd={canAdd} onQuickAdd={() => setQuickAddOpen(true)} />

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-2 border-b border-border/70 glass px-2 pt-[env(safe-area-inset-top)] sm:px-4">
          <GardenSwitcher gardens={gardens} activeGardenId={activeGardenId} />
          <ProfileMenu name={user.name} email={user.email} image={user.image} />
        </header>

        {/* Bottom padding keeps content clear of the mobile tab bar. */}
        <main className="mx-auto w-full max-w-5xl flex-1 px-4 pt-4 pb-28 sm:px-6 md:pb-10">
          {children}
        </main>
      </div>

      <BottomNav canAdd={canAdd} onQuickAdd={() => setQuickAddOpen(true)} />

      {canAdd && <AddSheet open={quickAddOpen} onOpenChange={setQuickAddOpen} mode={addMode} />}
    </div>
  );
}
