import { z } from "zod";
import { auth } from "@/app/(auth)/auth";
import type { ArtifactKind } from "@/components/chat/artifact";
import { getCachedDocumentsById } from "@/lib/db/document-cache";
import {
  deleteDocumentsByIdAfterTimestamp,
  getDocumentsById,
  saveDocument,
  updateDocumentContent,
} from "@/lib/db/queries";
import {
  ChatbotError,
  sessionInvalidatedResponse,
  SessionUserMissingError,
} from "@/lib/errors";

const documentSchema = z.object({
  content: z.string(),
  title: z.string(),
  kind: z.enum(["text", "code", "image", "sheet", "screen"]),
  isManualEdit: z.boolean().optional(),
});

// Cap a single batch fetch — large groups (e.g. 47-screen Stitch project)
// would otherwise issue 47 parallel SWR requests; with this batch endpoint
// the client folds them into one round-trip, but we still want a sensible
// upper bound so a malicious caller can't ask for 10k ids at once.
const MAX_BATCH_IDS = 100;

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  const idsParam = searchParams.get("ids");

  if (!(id || idsParam)) {
    return new ChatbotError(
      "bad_request:api",
      "Parameter id or ids is required"
    ).toResponse();
  }

  const session = await auth();
  if (!session?.user) {
    return new ChatbotError("unauthorized:document").toResponse();
  }

  // Batch path: `?ids=a,b,c` → returns `{ <id>: Document[] }`. Each id is
  // fetched through the same cached function, so a hit on one chat's
  // documents doesn't re-fetch when a sibling card mounts.
  if (idsParam) {
    const ids = idsParam
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    if (ids.length === 0) {
      return Response.json({}, { status: 200 });
    }
    if (ids.length > MAX_BATCH_IDS) {
      return new ChatbotError(
        "bad_request:api",
        `Too many ids (max ${MAX_BATCH_IDS})`
      ).toResponse();
    }
    if (!ids.every((value) => UUID_RE.test(value))) {
      return new ChatbotError(
        "bad_request:api",
        "ids must be UUIDs"
      ).toResponse();
    }

    const userId = session.user.id;
    const settled = await Promise.all(
      ids.map(async (docId) => {
        const docs = await getCachedDocumentsById(docId);
        // Filter out docs that don't belong to this user — the API never
        // mixes results across owners. A missing doc returns an empty
        // array so the client can distinguish "no such doc" from "found".
        if (docs.length > 0 && docs[0].userId !== userId) {
          return [docId, []] as const;
        }
        return [docId, docs] as const;
      })
    );
    const grouped = Object.fromEntries(settled);
    return Response.json(grouped, { status: 200 });
  }

  // Single-id path: existing API contract — returns `Document[]`.
  const documents = id ? await getCachedDocumentsById(id) : [];
  const [document] = documents;
  if (!document) {
    return new ChatbotError("not_found:document").toResponse();
  }
  if (document.userId !== session.user.id) {
    return new ChatbotError("forbidden:document").toResponse();
  }
  return Response.json(documents, { status: 200 });
}

export async function POST(request: Request) {
  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");

  if (!id) {
    return new ChatbotError(
      "bad_request:api",
      "Parameter id is required."
    ).toResponse();
  }

  const session = await auth();

  if (!session?.user) {
    return new ChatbotError("not_found:document").toResponse();
  }

  let content: string;
  let title: string;
  let kind: ArtifactKind;
  let isManualEdit: boolean | undefined;

  try {
    const parsed = documentSchema.parse(await request.json());
    content = parsed.content;
    title = parsed.title;
    kind = parsed.kind;
    isManualEdit = parsed.isManualEdit;
  } catch {
    return new ChatbotError(
      "bad_request:api",
      "Invalid request body."
    ).toResponse();
  }

  const documents = await getDocumentsById({ id });

  if (documents.length > 0) {
    const [doc] = documents;

    if (doc.userId !== session.user.id) {
      return new ChatbotError("forbidden:document").toResponse();
    }
  }

  if (isManualEdit && documents.length > 0) {
    const result = await updateDocumentContent({ id, content });
    return Response.json(result, { status: 200 });
  }

  let document: Awaited<ReturnType<typeof saveDocument>>;
  try {
    document = await saveDocument({
      id,
      content,
      title,
      kind,
      userId: session.user.id,
    });
  } catch (error) {
    if (error instanceof SessionUserMissingError) {
      console.warn("[auth] orphan JWT — clearing session cookie");
      return sessionInvalidatedResponse();
    }
    throw error;
  }

  return Response.json(document, { status: 200 });
}

export async function DELETE(request: Request) {
  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  const timestamp = searchParams.get("timestamp");

  if (!id) {
    return new ChatbotError(
      "bad_request:api",
      "Parameter id is required."
    ).toResponse();
  }

  if (!timestamp) {
    return new ChatbotError(
      "bad_request:api",
      "Parameter timestamp is required."
    ).toResponse();
  }

  const session = await auth();

  if (!session?.user) {
    return new ChatbotError("unauthorized:document").toResponse();
  }

  const documents = await getDocumentsById({ id });

  const [document] = documents;

  if (document.userId !== session.user.id) {
    return new ChatbotError("forbidden:document").toResponse();
  }

  const parsedTimestamp = new Date(timestamp);

  if (Number.isNaN(parsedTimestamp.getTime())) {
    return new ChatbotError(
      "bad_request:api",
      "Invalid timestamp."
    ).toResponse();
  }

  const documentsDeleted = await deleteDocumentsByIdAfterTimestamp({
    id,
    timestamp: parsedTimestamp,
  });

  return Response.json(documentsDeleted, { status: 200 });
}
