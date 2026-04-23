import { config } from "dotenv";
config({ path: ".env.local" });

import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { desc } from "drizzle-orm";
import { chat, message, document } from "../lib/db/schema";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function collectIds(msgs: { id: string; role: string; parts: unknown }[]): Set<string> {
  const ids = new Set<string>();
  for (const m of msgs) {
    if (m.role === "assistant" && UUID_RE.test(m.id)) ids.add(m.id);
    if (!Array.isArray(m.parts)) continue;
    for (const p of m.parts) {
      if (!p || typeof p !== "object") continue;
      const part = p as { type?: string; output?: { id?: string; siblingIds?: string[] }; data?: { primaryId?: string; siblingIds?: string[] } };
      if (part.type === "tool-createDocument" && part.output) {
        if (typeof part.output.id === "string") ids.add(part.output.id);
        if (Array.isArray(part.output.siblingIds)) for (const s of part.output.siblingIds) if (typeof s === "string") ids.add(s);
      } else if (part.type === "data-stitchImport" && part.data) {
        if (typeof part.data.primaryId === "string") ids.add(part.data.primaryId);
        if (Array.isArray(part.data.siblingIds)) for (const s of part.data.siblingIds) if (typeof s === "string") ids.add(s);
      }
    }
  }
  return ids;
}

async function main() {
  const client = postgres(process.env.POSTGRES_URL ?? "", { max: 1 });
  const db = drizzle(client);

  const allDocs = await db.select().from(document);
  const docIds = new Set(allDocs.map((d) => d.id));
  console.log("docs in db: %d (unique ids)", docIds.size);

  const chats = await db.select().from(chat).orderBy(desc(chat.createdAt));
  console.log("chats in db: %d", chats.length);

  const referenced = new Set<string>();
  for (const c of chats) {
    const msgs = await db.select({ id: message.id, role: message.role, parts: message.parts }).from(message).where((() => {
      const { eq } = require("drizzle-orm");
      return eq(message.chatId, c.id);
    })());
    const ids = collectIds(msgs);
    for (const id of ids) referenced.add(id);
  }
  console.log("docs referenced by active chats: %d", referenced.size);

  const orphans = [...docIds].filter((id) => !referenced.has(id));
  console.log("orphan docs (in db but not referenced by any chat): %d", orphans.length);
  for (const id of orphans.slice(0, 20)) {
    const docs = allDocs.filter((d) => d.id === id);
    for (const d of docs) {
      console.log("  orphan id=%s kind=%s title=%j contentLen=%d userId=%s createdAt=%s", d.id, d.kind, d.title, (d.content ?? "").length, d.userId, d.createdAt.toISOString());
    }
  }
  if (orphans.length > 20) console.log("  ...and %d more", orphans.length - 20);

  await client.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
