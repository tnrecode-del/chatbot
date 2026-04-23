import "server-only";

import { createMCPClient, type MCPClient } from "@ai-sdk/mcp";
import { z } from "zod";

const STITCH_MCP_URL = "https://stitch.googleapis.com/mcp";

// Stitch returns html as either an inline string or a { downloadUrl } object,
// depending on which tool variant fires. Accept both.
const htmlShape = z.union([
  z.string(),
  z.object({ downloadUrl: z.string().optional() }),
]);

const screenShape = z
  .object({
    // Stitch returns the canonical id as `name` (e.g. "projects/123/screens/456").
    // Older responses sometimes use `screen_id`; accept both.
    name: z.string().optional(),
    screen_id: z.string().optional(),
    title: z.string().optional(),
    deviceType: z.string().optional(),
    html: htmlShape.optional(),
    htmlCode: htmlShape.optional(),
    screenshot: z.object({ downloadUrl: z.string().optional() }).optional(),
  })
  .passthrough();

export const stitchOutputSchemas = {
  create_project: z
    .object({
      name: z.string().optional(),
      project_id: z.string().optional(),
      id: z.string().optional(),
      title: z.string().optional(),
    })
    .passthrough(),
  list_projects: z
    .object({
      projects: z
        .array(
          z
            .object({
              name: z.string().optional(),
              project_id: z.string().optional(),
              id: z.string().optional(),
              title: z.string().optional(),
              createdAt: z.string().optional(),
            })
            .passthrough()
        )
        .optional(),
    })
    .passthrough(),
  generate_screen_from_text: z
    .object({
      // Flat single-screen shape
      screen_id: z.string().optional(),
      title: z.string().optional(),
      html: htmlShape.optional(),
      // Multi-screen / nested shape. Stitch returns a heterogeneous list of
      // outputComponents — only some carry a `design.screens` payload; others
      // are metadata blocks we don't care about. Keep the `design` field
      // optional so parsing doesn't fail on the non-screen entries.
      screens: z.array(screenShape).optional(),
      outputComponents: z
        .array(
          z
            .object({
              design: z
                .object({
                  screens: z.array(screenShape).optional(),
                })
                .optional(),
            })
            .passthrough()
        )
        .optional(),
    })
    .passthrough(),
  get_screen: screenShape,
  edit_screens: z
    .object({
      screen_id: z.string().optional(),
      html: htmlShape.optional(),
      screens: z.array(screenShape).optional(),
    })
    .passthrough(),
  list_screens: z
    .object({
      screens: z.array(screenShape).optional(),
    })
    .passthrough(),
} as const;

export type StitchToolName = keyof typeof stitchOutputSchemas;
export type StitchToolOutput<K extends StitchToolName> = z.infer<
  (typeof stitchOutputSchemas)[K]
>;

export class StitchConnectionError extends Error {
  constructor(
    message: string,
    public cause?: unknown
  ) {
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
  toolsPromise: Promise<
    Record<
      string,
      { execute: (args: unknown, ctx: unknown) => Promise<unknown> }
    >
  >;
};

// LRU bound — long-lived Node workers (e.g. dev server) accumulate one
// entry per (user, key-suffix) pair indefinitely without this. On serverless
// the cap rarely matters because instances are short-lived, but it keeps
// memory predictable everywhere. Map preserves insertion order, so reading
// + re-inserting an entry promotes it to "most recent".
const MAX_CACHED_CLIENTS = 64;
const clientCache = new Map<string, CachedClient>();

function touchCacheEntry(key: string, entry: CachedClient): void {
  clientCache.delete(key);
  clientCache.set(key, entry);
  while (clientCache.size > MAX_CACHED_CLIENTS) {
    const oldestKey = clientCache.keys().next().value;
    if (!oldestKey) {
      break;
    }
    const evicted = clientCache.get(oldestKey);
    clientCache.delete(oldestKey);
    evicted?.client.close().catch(() => {
      /* best-effort cleanup */
    });
  }
}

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
    touchCacheEntry(key, cached);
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
    throw new StitchConnectionError("Failed to connect to Stitch MCP", error);
  }

  const toolsPromise = client.tools() as unknown as Promise<
    Record<
      string,
      { execute: (args: unknown, ctx: unknown) => Promise<unknown> }
    >
  >;

  const entry: CachedClient = { client, toolsPromise };
  touchCacheEntry(key, entry);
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
    structuredContent?: unknown;
    isError?: boolean;
  };
  if (wrapped?.isError && wrapped.content?.[0]?.text) {
    throw new Error(wrapped.content[0].text);
  }
  // MCP 2025-06+ spec: structuredContent carries the typed JSON payload
  // while content[0].text is the human-readable form. Some Stitch tools
  // (notably list_screens) leave content[0].text as "{}" and put the real
  // data in structuredContent — prefer the structured form when present.
  if (wrapped?.structuredContent !== undefined) {
    return wrapped.structuredContent;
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

// Each entry is a bare apex domain. A hostname passes validation only if
// it IS the apex or is a proper subdomain (ends with "." + apex). We never
// do a raw `endsWith("googleapis.com")` — that would let a host like
// `notgoogleapis.com` or `evil-googleapis.com` through.
const STITCH_ALLOWED_HOST_APEXES = [
  "googleapis.com",
  "usercontent.google.com",
  "googleusercontent.com",
];

function isAllowedStitchHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return STITCH_ALLOWED_HOST_APEXES.some(
    (apex) => lower === apex || lower.endsWith(`.${apex}`)
  );
}

export function validateStitchDownloadUrl(url: string): void {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("Invalid Stitch download URL");
  }
  if (parsed.protocol !== "https:") {
    throw new Error(
      `Refusing non-HTTPS Stitch download URL: ${parsed.protocol}`
    );
  }
  if (!isAllowedStitchHost(parsed.hostname)) {
    throw new Error(`Refusing to fetch untrusted host: ${parsed.hostname}`);
  }
}

const LINK_BLOCKER_SCRIPT = `<script>document.addEventListener("click",function(e){var a=e.target&&e.target.closest&&e.target.closest("a");if(a){e.preventDefault();e.stopPropagation();}},true);</script>`;

export function sanitizeStitchHtml(html: string): string {
  // Case-insensitive — Stitch HTML has shown up with `</HEAD>` in rare
  // cases. `.replace` with a regex still replaces only the first match,
  // which is the intent here.
  const headRe = /<\/head>/i;
  if (headRe.test(html)) {
    return html.replace(headRe, `${LINK_BLOCKER_SCRIPT}$&`);
  }
  // No head tag — prepend to the body or whole doc.
  return `${LINK_BLOCKER_SCRIPT}${html}`;
}

export async function fetchStitchHtml(downloadUrl: string): Promise<string> {
  validateStitchDownloadUrl(downloadUrl);
  // Reject redirects: the allowlist is only checked against the initial URL,
  // and an attacker-controlled 302 off a trusted host would otherwise bypass it
  // (e.g. into the cloud instance metadata endpoint).
  const res = await fetch(downloadUrl, {
    headers: { Accept: "text/html,*/*" },
    redirect: "error",
  });
  if (!res.ok) {
    const snippet = await res.text().catch(() => "");
    throw new Error(
      `Stitch HTML fetch failed: ${res.status} ${res.statusText}${snippet ? ` — ${snippet.slice(0, 200)}` : ""}`
    );
  }
  const html = await res.text();
  if (!html.trim()) {
    throw new Error("Stitch returned empty HTML");
  }
  return sanitizeStitchHtml(html);
}

/**
 * Resolve a screen's HTML from either an inline string or a downloadUrl.
 * Returns sanitized HTML, or null if no source is available.
 */
export async function resolveScreenHtml(input: {
  html?: string | { downloadUrl?: string };
  htmlCode?: string | { downloadUrl?: string };
}): Promise<string | null> {
  const candidates = [input.html, input.htmlCode];
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim().length > 0) {
      return sanitizeStitchHtml(candidate);
    }
    if (
      candidate &&
      typeof candidate === "object" &&
      typeof candidate.downloadUrl === "string"
    ) {
      return await fetchStitchHtml(candidate.downloadUrl);
    }
  }
  return null;
}

/**
 * Extract a project identifier from create_project / list_projects entries.
 * Stitch returns the identifier under several different keys and sometimes as a
 * full resource path (e.g. `projects/1234567890`). Strip the prefix so downstream
 * tools (`generate_screen_from_text`) receive the bare id they expect.
 */
export function extractProjectId(project: {
  name?: string;
  project_id?: string;
  id?: string;
}): string | null {
  const candidate = project.project_id ?? project.id ?? project.name;
  if (!candidate) {
    return null;
  }
  return candidate.includes("/")
    ? (candidate.split("/").at(-1) ?? candidate)
    : candidate;
}

/**
 * Stitch identifies screens with a resource path `projects/{projectId}/screens/{screenId}`
 * stored under `name`. edit_screens expects the short id; get_screen expects the full
 * resource path. Keep both forms available to callers.
 */
export function extractScreenIds(screen: {
  name?: string;
  screen_id?: string;
}): { shortId: string | null; resourceName: string | null } {
  const name = screen.name;
  if (name && name.includes("/")) {
    const shortId = name.split("/").at(-1) ?? null;
    return { shortId, resourceName: name };
  }
  const shortId = screen.screen_id ?? name ?? null;
  return { shortId, resourceName: null };
}

export function buildScreenResourceName(
  projectId: string,
  screenId: string
): string {
  if (screenId.includes("/")) {
    return screenId;
  }
  return `projects/${projectId}/screens/${screenId}`;
}

/**
 * Shape of the screen entries returned by Stitch's generate/edit/list
 * tools. Fields are optional because Stitch often echoes only a subset
 * depending on which tool was called.
 */
export type StitchScreenLike = {
  name?: string;
  screen_id?: string;
  title?: string;
  deviceType?: string;
  html?: string | { downloadUrl?: string };
  htmlCode?: string | { downloadUrl?: string };
};

/**
 * Two-step HTML resolution used by both the screen-artifact generator and
 * the project-import flow. If Stitch didn't include HTML in the initial
 * response, we fall back to `get_screen` for the same id and resolve the
 * htmlCode downloadUrl from there.
 */
export async function resolveScreenHtmlWithFallback({
  userId,
  apiKey,
  screen,
  projectId,
}: {
  userId: string;
  apiKey: string;
  screen: StitchScreenLike;
  projectId: string;
}): Promise<{ html: string | null; deviceType?: string }> {
  const direct = await resolveScreenHtml(screen);
  if (direct) {
    return { html: direct, deviceType: screen.deviceType };
  }
  const { shortId, resourceName } = extractScreenIds(screen);
  const fullName =
    resourceName ??
    (shortId ? buildScreenResourceName(projectId, shortId) : null);
  if (!fullName) {
    return { html: null, deviceType: screen.deviceType };
  }
  try {
    const detail = await callStitchTool(userId, apiKey, "get_screen", {
      name: fullName,
    });
    const html = await resolveScreenHtml(detail);
    return {
      html,
      deviceType: detail.deviceType ?? screen.deviceType,
    };
  } catch (error) {
    console.error(
      "[screen] get_screen fallback failed:",
      error instanceof Error ? error.message : error
    );
    return { html: null, deviceType: screen.deviceType };
  }
}
