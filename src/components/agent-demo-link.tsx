import { Bot } from "lucide-react";
import { useTranslations } from "next-intl";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Where the static agent demo lives. See src/lib/agent-hosting.ts. */
export const AGENT_DEMO_PATH = "/agent/";

/**
 * Entry point to the public AI demo.
 *
 * Deliberately a plain `<a>`, not the next-intl `Link`: `/agent/` is a static
 * site served outside the locale and auth routing, so it must be a full-page
 * navigation with no locale prefix, no client-side routing and no session.
 */
export function AgentDemoLink({ className }: { className?: string }) {
  const t = useTranslations("agentDemo");
  return (
    <a
      href={AGENT_DEMO_PATH}
      className={cn(buttonVariants({ variant: "outline", size: "touch" }), "w-full", className)}
    >
      <Bot className="size-5 text-harvest" aria-hidden />
      {t("link")}
    </a>
  );
}
