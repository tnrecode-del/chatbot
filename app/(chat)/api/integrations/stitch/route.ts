import { auth } from "@/app/(auth)/auth";
import {
  callStitchTool,
  clearStitchClient,
  StitchAuthError,
} from "@/lib/ai/mcp/stitch";
import {
  deleteStitchIntegration,
  getStitchIntegration,
  saveStitchIntegration,
} from "@/lib/db/queries";
import { ChatbotError } from "@/lib/errors";
import { z } from "zod";

const bodySchema = z.object({
  apiKey: z.string().min(10).max(512),
});

export async function GET() {
  const session = await auth();
  if (!session?.user?.id) {
    return new ChatbotError("unauthorized:api").toResponse();
  }

  const integration = await getStitchIntegration(session.user.id);
  if (!integration) {
    return Response.json({ connected: false });
  }

  return Response.json({
    connected: true,
    keyHint: integration.keyHint,
    connectedAt: integration.connectedAt,
  });
}

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user?.id) {
    return new ChatbotError("unauthorized:api").toResponse();
  }

  const parsed = bodySchema.safeParse(
    await request.json().catch(() => null)
  );
  if (!parsed.success) {
    return Response.json(
      { error: "Invalid request body" },
      { status: 400 }
    );
  }

  const { apiKey } = parsed.data;
  const userId = session.user.id;

  try {
    await callStitchTool(userId, apiKey, "list_projects", {});
  } catch (error) {
    clearStitchClient(userId);
    if (error instanceof StitchAuthError) {
      return Response.json(
        { error: "Invalid Stitch API key" },
        { status: 401 }
      );
    }
    const message = error instanceof Error ? error.message : "Connection failed";
    return Response.json({ error: message }, { status: 502 });
  }

  await saveStitchIntegration({ userId, apiKey });

  const integration = await getStitchIntegration(userId);
  return Response.json({
    connected: true,
    keyHint: integration?.keyHint,
    connectedAt: integration?.connectedAt,
  });
}

export async function DELETE() {
  const session = await auth();
  if (!session?.user?.id) {
    return new ChatbotError("unauthorized:api").toResponse();
  }

  await deleteStitchIntegration(session.user.id);
  clearStitchClient(session.user.id);

  return Response.json({ connected: false });
}
