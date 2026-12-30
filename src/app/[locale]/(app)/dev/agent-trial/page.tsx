import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { agentTrialEnabled } from "@/lib/agent-trial/config";
import { getActiveGarden } from "@/lib/gardens";
import { AgentTrial } from "@/components/dev/agent-trial";

// AI-01 (#327) throwaway trial page. Not linked from the app. 404 in production.
// Plain English on purpose: it is deleted once AI-04 lands, so it has no catalog keys.
export default async function AgentTrialPage({ params }: { params: Promise<{ locale: string }> }) {
  if (!agentTrialEnabled()) notFound();
  const { locale } = await params;
  setRequestLocale(locale);

  const active = await getActiveGarden();
  return <AgentTrial gardenId={active?.id ?? null} />;
}
