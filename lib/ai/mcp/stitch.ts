import "server-only";

import { createMCPClient, type MCPClient } from "@ai-sdk/mcp";
import { z } from "zod";

const STITCH_MCP_URL = "https://stitch.googleapis.com/mcp";

export const stitchOutputSchemas = {
  create_project: z.object({
    name: z.string(),
    title: z.string().optional(),
  }),
  list_projects: z.object({
    projects: z.array(
      z.object({
        name: z.string(),
        title: z.string().optional(),
        createdAt: z.string().optional(),
      })
    ),
  }),
  generate_screen_from_text: z.object({
    outputComponents: z
      .array(
        z.object({
          design: z.object({
            screens: z.array(
              z.object({
                screen_id: z.string(),
                title: z.string().optional(),
                deviceType: z.string().optional(),
                html: z
                  .object({
                    downloadUrl: z.string().optional(),
                  })
                  .optional(),
                screenshot: z
                  .object({
                    downloadUrl: z.string().optional(),
                  })
                  .optional(),
              })
            ),
          }),
        })
      )
      .optional(),
    screens: z
      .array(
        z.object({
          screen_id: z.string(),
          title: z.string().optional(),
          deviceType: z.string().optional(),
          html: z
            .object({ downloadUrl: z.string().optional() })
            .optional(),
          screenshot: z
            .object({ downloadUrl: z.string().optional() })
            .optional(),
        })
      )
      .optional(),
  }),
  get_screen: z.object({
    screen_id: z.string().optional(),
    title: z.string().optional(),
    deviceType: z.string().optional(),
    htmlCode: z
      .object({ downloadUrl: z.string().optional() })
      .optional(),
    html: z.object({ downloadUrl: z.string().optional() }).optional(),
    screenshot: z
      .object({ downloadUrl: z.string().optional() })
      .optional(),
  }),
  edit_screens: z.object({
    screens: z
      .array(
        z.object({
          screen_id: z.string(),
          title: z.string().optional(),
          deviceType: z.string().optional(),
          html: z
            .object({ downloadUrl: z.string().optional() })
            .optional(),
          screenshot: z
            .object({ downloadUrl: z.string().optional() })
            .optional(),
        })
      )
      .optional(),
  }),
  list_screens: z.object({
    screens: z.array(
      z.object({
        name: z.string(),
        title: z.string().optional(),
        deviceType: z.string().optional(),
      })
    ),
  }),
} as const;

export type StitchToolName = keyof typeof stitchOutputSchemas;
export type StitchToolOutput<K extends StitchToolName> = z.infer<
  (typeof stitchOutputSchemas)[K]
>;

export class StitchConnectionError extends Error {
  constructor(message: string, public cause?: unknown) {
    super(message);
    this.name = "StitchConnectionError";
  }
}

export class StitchAuthError extends Error {
  constructor(message = "Invalid Stitch API key") {
    super(message);
    this.name = "StitchAuthError";
  }
}

export class StitchRateLimitError extends Error {
  constructor(message = "Stitch rate limit exceeded") {
    super(message);
    this.name = "StitchRateLimitError";
  }
}

type CachedClient = {
  client: MCPClient;
  toolsPromise: Promise<Record<string, { execute: (args: unknown, ctx: unknown) => Promise<unknown> }>>;
};

const clientCache = new Map<string, CachedClient>();

function cacheKey(userId: string, apiKey: string): string {
  // Last 8 chars of key disambiguate rotations without storing the key itself.
  return `${userId}::${apiKey.slice(-8)}`;
}

async function getClient(
  userId: string,
  apiKey: string
): Promise<CachedClient> {
  const key = cacheKey(userId, apiKey);
  const cached = clientCache.get(key);
  if (cached) {
    return cached;
  }

  let client: MCPClient;
  try {
    client = await createMCPClient({
      transport: {
        type: "http",
        url: STITCH_MCP_URL,
        headers: { "X-Goog-Api-Key": apiKey },
      },
    });
  } catch (error) {
    throw new StitchConnectionError(
      "Failed to connect to Stitch MCP",
      error
    );
  }

  const toolsPromise = client.tools() as unknown as Promise<
    Record<
      string,
      { execute: (args: unknown, ctx: unknown) => Promise<unknown> }
    >
  >;

  const entry: CachedClient = { client, toolsPromise };
  clientCache.set(key, entry);
  return entry;
}

export function clearStitchClient(userId: string): void {
  for (const key of clientCache.keys()) {
    if (key.startsWith(`${userId}::`)) {
      const entry = clientCache.get(key);
      clientCache.delete(key);
      entry?.client.close().catch(() => {});
    }
  }
}

function unwrapMcpResponse(raw: unknown): unknown {
  const wrapped = raw as {
    content?: Array<{ type: string; text?: string }>;
    isError?: boolean;
  };
  if (wrapped?.isError && wrapped.content?.[0]?.text) {
    throw new Error(wrapped.content[0].text);
  }
  if (wrapped?.content?.[0]?.text) {
    try {
      return JSON.parse(wrapped.content[0].text);
    } catch {
      return wrapped.content[0].text;
    }
  }
  return raw;
}

function mapStitchError(err: unknown): Error {
  if (
    err instanceof StitchAuthError ||
    err instanceof StitchRateLimitError ||
    err instanceof StitchConnectionError
  ) {
    return err;
  }
  const message = err instanceof Error ? err.message : String(err);
  if (/401|unauthori[sz]ed|api key/i.test(message)) {
    return new StitchAuthError(message);
  }
  if (/429|rate limit|too many/i.test(message)) {
    return new StitchRateLimitError(message);
  }
  return err instanceof Error ? err : new Error(message);
}

export async function callStitchTool<K extends StitchToolName>(
  userId: string,
  apiKey: string,
  name: K,
  args: Record<string, unknown> = {}
): Promise<StitchToolOutput<K>> {
  const { toolsPromise } = await getClient(userId, apiKey);
  const tools = await toolsPromise;
  const tool = tools[name];
  if (!tool) {
    throw new StitchConnectionError(`Stitch tool not found: ${name}`);
  }

  let raw: unknown;
  try {
    raw = await tool.execute(args, {
      messages: [],
      toolCallId: name,
    });
  } catch (error) {
    throw mapStitchError(error);
  }

  const unwrapped = unwrapMcpResponse(raw);
  const schema = stitchOutputSchemas[name];
  const parsed = schema.safeParse(unwrapped);
  if (!parsed.success) {
    // Surface as a generic error; the handler decides user-facing messaging.
    throw new Error(
      `Stitch ${name} returned an unexpected payload: ${parsed.error.message}`
    );
  }
  return parsed.data as StitchToolOutput<K>;
}

export function validateStitchDownloadUrl(url: string): void {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("Invalid Stitch download URL");
  }
  if (!parsed.hostname.endsWith(".googleapis.com")) {
    throw new Error(
      `Refusing to fetch non-googleapis.com URL: ${parsed.hostname}`
    );
  }
}

const LINK_BLOCKER_SCRIPT = `<script>document.addEventListener("click",function(e){var a=e.target&&e.target.closest&&e.target.closest("a");if(a){e.preventDefault();e.stopPropagation();}},true);</script>`;

export function sanitizeStitchHtml(html: string): string {
  if (html.includes("</head>")) {
    return html.replace("</head>", `${LINK_BLOCKER_SCRIPT}</head>`);
  }
  // No head tag — prepend to the body or whole doc.
  return `${LINK_BLOCKER_SCRIPT}${html}`;
}

export async function fetchStitchHtml(downloadUrl: string): Promise<string> {
  validateStitchDownloadUrl(downloadUrl);
  const res = await fetch(downloadUrl, {
    headers: { Accept: "text/html" },
  });
  if (!res.ok) {
    throw new Error(
      `Stitch HTML fetch failed: ${res.status} ${res.statusText}`
    );
  }
  const html = await res.text();
  return sanitizeStitchHtml(html);
}
