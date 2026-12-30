import { agentTrialEnabled, trialFiles } from "@/lib/agent-trial/config";

// AI-01 trial files for the engine. 404 in production, so nothing here ships as a feature.
export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  if (!agentTrialEnabled() || !Object.hasOwn(trialFiles, file)) {
    return new Response("Not found", { status: 404 });
  }
  return Response.json(trialFiles[file], { headers: { "Cache-Control": "no-store" } });
}
