import { appAgentFiles } from "@/lib/assistant/network";

// The in-app assistant's manifest and network (AI-04). The engine fetches them without cookies,
// so the route cannot be session-gated. They hold only instructions and tool names: no secrets,
// no garden data, so serving them to anyone is harmless. Garden data and every change still go
// through server actions that check the session and the garden role.
const files = appAgentFiles();

export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  if (!Object.hasOwn(files, file)) return new Response("Not found", { status: 404 });
  return Response.json(files[file], { headers: { "Cache-Control": "no-store" } });
}
