"use client";

import { useTheme } from "next-themes";
import { useLocale, useTranslations } from "next-intl";
import { signOut } from "next-auth/react";
import { Bot, Languages, LogOut, Monitor, Moon, Settings, Sun } from "lucide-react";
import { usePathname, useRouter } from "@/i18n/navigation";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { AGENT_DEMO_PATH } from "@/components/agent-demo-link";
import { locales } from "@/i18n/routing";

const LOCALE_LABELS: Record<string, string> = { lt: "Lietuvių", en: "English" };

export function ProfileMenu({
  name,
  email,
  image,
}: {
  name?: string | null;
  email?: string | null;
  image?: string | null;
}) {
  const t = useTranslations("common");
  const tAuth = useTranslations("auth");
  const tNav = useTranslations("nav");
  const tDemo = useTranslations("agentDemo");
  const { theme, setTheme } = useTheme();
  const locale = useLocale();
  const pathname = usePathname();
  const router = useRouter();

  const initials = (name ?? email ?? "?").trim().charAt(0).toUpperCase();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-touch" aria-label={tNav("profile")}>
          <Avatar className="size-9">
            {image && <AvatarImage src={image} alt="" />}
            <AvatarFallback>{initials}</AvatarFallback>
          </Avatar>
        </Button>
      </DropdownMenuTrigger>

      <DropdownMenuContent align="end" className="min-w-60 landscape-short:min-w-80">
        <DropdownMenuLabel className="flex flex-col gap-0.5 landscape-short:sr-only">
          <span className="truncate font-medium">{name ?? tAuth("signedInAs", { name: "" })}</span>
          {email && <span className="truncate text-base text-muted-foreground">{email}</span>}
        </DropdownMenuLabel>

        <DropdownMenuSeparator className="landscape-short:hidden" />

        <DropdownMenuItem onSelect={() => router.push("/settings")} className="gap-2">
          <Settings className="size-4" aria-hidden />
          {tNav("settings")}
        </DropdownMenuItem>

        {/* Plain anchor: /agent/ is a static site outside locale and auth routing. */}
        <DropdownMenuItem asChild className="gap-2">
          <a href={AGENT_DEMO_PATH}>
            <Bot className="size-4 text-harvest" aria-hidden />
            {tDemo("link")}
          </a>
        </DropdownMenuItem>

        <DropdownMenuSeparator />

        <DropdownMenuLabel className="text-base font-normal text-muted-foreground landscape-short:sr-only">
          {t("theme")}
        </DropdownMenuLabel>
        <div
          role="group"
          aria-label={t("theme")}
          className="landscape-short:grid landscape-short:grid-cols-3"
        >
          {(
            [
              ["light", Sun, t("themeLight")],
              ["dark", Moon, t("themeDark")],
              ["system", Monitor, t("themeSystem")],
            ] as const
          ).map(([value, Icon, label]) => (
            <DropdownMenuItem
              key={value}
              onSelect={() => setTheme(value)}
              className="gap-2 landscape-short:gap-1 landscape-short:px-1"
            >
              <Icon className="size-4" aria-hidden />
              {label}
              {theme === value && (
                <span className="ml-auto text-base text-primary landscape-short:ml-0">●</span>
              )}
            </DropdownMenuItem>
          ))}
        </div>

        <DropdownMenuSeparator />

        <DropdownMenuLabel className="text-base font-normal text-muted-foreground landscape-short:sr-only">
          {t("language")}
        </DropdownMenuLabel>
        <div
          role="group"
          aria-label={t("language")}
          className="landscape-short:grid landscape-short:grid-cols-2"
        >
          {locales.map((code) => (
            <DropdownMenuItem
              key={code}
              onSelect={() => router.replace(pathname, { locale: code })}
              className="gap-2 landscape-short:gap-1 landscape-short:px-1"
            >
              <Languages className="size-4" aria-hidden />
              {LOCALE_LABELS[code]}
              {locale === code && (
                <span className="ml-auto text-base text-primary landscape-short:ml-0">●</span>
              )}
            </DropdownMenuItem>
          ))}
        </div>

        <DropdownMenuSeparator />

        <DropdownMenuItem onSelect={() => signOut({ redirectTo: "/sign-in" })} className="gap-2">
          <LogOut className="size-4" aria-hidden />
          {tAuth("signOut")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
