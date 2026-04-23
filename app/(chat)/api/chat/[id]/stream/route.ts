import { UI_MESSAGE_STREAM_HEADERS } from "ai";
import { auth } from "@/app/(auth)/auth";
import { getChatById, getStreamIdsByChatId } from "@/lib/db/queries";
import { ChatbotError } from "@/lib/errors";
import { getStreamContext } from "../../route";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: chatId } = await params;
  console.log(`[resume] GET for chat ${chatId}`);

  const session = await auth();
  if (!session?.user) {
    console.log("[resume] no session → 401");
    return new ChatbotError("unauthorized:chat").toResponse();
  }

  const chat = await getChatById({ id: chatId });
  // Collapse "not found" and "forbidden private" into the same response so an
  // authenticated caller cannot enumerate which chat IDs exist by probing.
  if (!chat || (chat.userId !== session.user.id && chat.visibility !== "public")) {
    console.log("[resume] chat unavailable to caller → 204");
    return new Response(null, { status: 204 });
  }

  const streamContext = getStreamContext();
  if (!streamContext) {
    console.log("[resume] no stream context (REDIS_URL?) → 204");
    return new Response(null, { status: 204 });
  }

  const streamIds = await getStreamIdsByChatId({ chatId });
  console.log(`[resume] found ${streamIds.length} stream id(s) for chat`);
  const latest = streamIds.at(-1);
  if (!latest) {
    return new Response(null, { status: 204 });
  }

  const resumedStream = await streamContext.resumeExistingStream(latest);
  if (!resumedStream) {
    console.log(`[resume] resumeExistingStream(${latest}) returned null → 204`);
    return new Response(null, { status: 204 });
  }

  console.log(`[resume] piping stream ${latest} back to client`);
  return new Response(resumedStream.pipeThrough(new TextEncoderStream()), {
    headers: UI_MESSAGE_STREAM_HEADERS,
  });
}
