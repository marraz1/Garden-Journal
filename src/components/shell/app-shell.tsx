"use client";

import { useRef, useState, type MouseEvent } from "react";
import type { MemberRole } from "@/db/schema";
import { usePathname } from "@/i18n/navigation";
import { resolveAddSheetMode } from "@/lib/add-sheet";
import { cn } from "@/lib/utils";
import type { GardenSummary } from "@/lib/gardens";
import { AssistantConnectReturn } from "@/components/assistant/assistant-connect-return";
import { AssistantProvider } from "@/components/assistant/assistant-provider";
import { AssistantHint } from "@/components/assistant/assistant-hint";
import { ChatButton } from "@/components/assistant/chat-button";
import { AssistantWindowHost } from "@/components/assistant/assistant-window-host";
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
  activeIsV2: boolean;
  children: React.ReactNode;
}

export function AppShell({
  user,
  gardens,
  activeGardenId,
  activeRole,
  activeIsV2,
  children,
}: AppShellProps) {
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  // The sheet is a controlled Dialog without a Trigger, so Radix has nothing to
  // hand focus back to on close; remember the button that opened it.
  const openerRef = useRef<HTMLElement | null>(null);
  const openQuickAdd = (e: MouseEvent<HTMLElement>) => {
    openerRef.current = e.currentTarget;
    setQuickAddOpen(true);
  };
  const pathname = usePathname();
  const addMode = resolveAddSheetMode({ role: activeRole, isV2: activeIsV2, pathname });
  const canAdd = addMode !== "hidden";

  const hasChat = activeGardenId !== null;

  return (
    <AssistantProvider gardenId={activeGardenId} role={activeRole} ownerKey={user.email ?? null}>
      <AssistantConnectReturn />
      <div className="flex min-h-dvh">
        <SideNav canAdd={canAdd} onQuickAdd={openQuickAdd} />

        {/* The docked assistant (AI-22) publishes its width; the column narrows instead of sitting under the panel. */}
        <div className="flex min-w-0 flex-1 flex-col md:pr-[var(--assistant-dock,0px)] motion-safe:md:transition-[padding] motion-safe:md:duration-200">
          <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-2 border-b border-border/70 glass px-2 pt-[env(safe-area-inset-top)] sm:px-4">
            <GardenSwitcher gardens={gardens} activeGardenId={activeGardenId} />
            <ProfileMenu name={user.name} email={user.email} image={user.image} />
          </header>

          {/* Bottom padding keeps content clear of the mobile tab bar and, when shown, the chat button above it. */}
          <main
            className={cn(
              "mx-auto w-full max-w-5xl flex-1 px-4 pt-4 sm:px-6",
              hasChat ? "pb-44 md:pb-24" : "pb-28 md:pb-10",
            )}
          >
            {children}
          </main>
        </div>

        <BottomNav canAdd={canAdd} onQuickAdd={openQuickAdd} />

        <ChatButton hasActiveGarden={hasChat} />
        <AssistantHint hasActiveGarden={hasChat} />
        {hasChat && <AssistantWindowHost />}

        {canAdd && (
          <AddSheet
            open={quickAddOpen}
            onOpenChange={setQuickAddOpen}
            mode={addMode}
            returnFocusRef={openerRef}
          />
        )}
      </div>
    </AssistantProvider>
  );
}
