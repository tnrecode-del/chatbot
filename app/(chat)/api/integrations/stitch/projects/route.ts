import { auth } from "@/app/(auth)/auth";
import {
  callStitchTool,
  extractProjectId,
} from "@/lib/ai/mcp/stitch";
import {
  getBoundStitchProjectIds,
  getStitchIntegration,
} from "@/lib/db/queries";
import { ChatbotError } from "@/lib/errors";

export async function GET(request: Request) {
  const session = await auth();
  if (!session?.user?.id) {
    return new ChatbotError("unauthorized:api").toResponse();
  }

  const integration = await getStitchIntegration(session.user.id);
  if (!integration) {
    return Response.json({ projects: [] });
  }

  const { searchParams } = new URL(request.url);
  const unboundOnly = searchParams.get("unbound") === "1";

  try {
    const result = await callStitchTool(
      session.user.id,
      integration.apiKey,
      "list_projects",
      {}
    );
    let projects = result.projects ?? [];

    if (unboundOnly) {
      const boundIds = new Set(
        await getBoundStitchProjectIds({ userId: session.user.id })
      );
      projects = projects.filter((project) => {
        const id = extractProjectId(project);
        return id ? !boundIds.has(id) : true;
      });
    }

    return Response.json({ projects });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to list projects";
    return Response.json({ error: message, projects: [] }, { status: 502 });
  }
}
