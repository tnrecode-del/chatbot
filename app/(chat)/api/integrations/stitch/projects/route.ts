import { auth } from "@/app/(auth)/auth";
import { callStitchTool } from "@/lib/ai/mcp/stitch";
import { getStitchIntegration } from "@/lib/db/queries";
import { ChatbotError } from "@/lib/errors";

export async function GET() {
  const session = await auth();
  if (!session?.user?.id) {
    return new ChatbotError("unauthorized:api").toResponse();
  }

  const integration = await getStitchIntegration(session.user.id);
  if (!integration) {
    return Response.json({ projects: [] });
  }

  try {
    const result = await callStitchTool(
      session.user.id,
      integration.apiKey,
      "list_projects",
      {}
    );
    return Response.json({ projects: result.projects ?? [] });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to list projects";
    return Response.json({ error: message, projects: [] }, { status: 502 });
  }
}
