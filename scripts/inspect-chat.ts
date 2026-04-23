import { config } from "dotenv";
config({ path: ".env.local" });

import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { eq } from "drizzle-orm";
import { chat, message, document } from "../lib/db/schema";

async function main() {
  const client = postgres(process.env.POSTGRES_URL ?? "", { max: 1 });
  const db = drizzle(client);

  const chatId = process.argv[2];
  if (!chatId) {
    throw new Error("usage: tsx scripts/inspect-chat.ts <chatId>");
  }

  const [c] = await db.select().from(chat).where(eq(chat.id, chatId));
  console.log("chat: %j", c ? { id: c.id, title: c.title, userId: c.userId } : null);

  const msgs = await db.select().from(message).where(eq(message.chatId, chatId));
  console.log("messages count: %d", msgs.length);
  for (const m of msgs) {
    const parts = m.parts as unknown[];
    console.log("  msg id=%s role=%s parts=%d", m.id, m.role, parts.length);
    for (const p of parts) {
      console.log("    part: %s", JSON.stringify(p).slice(0, 400));
    }
  }

  const assistantMsgIds = msgs.filter((m) => m.role === "assistant").map((m) => m.id);
  for (const mid of assistantMsgIds) {
    const docs = await db.select().from(document).where(eq(document.id, mid));
    console.log("docs for msgId=%s count=%d", mid, docs.length);
    for (const d of docs) {
      console.log("  doc id=%s title=%j kind=%s contentLen=%d userId=%s createdAt=%s", d.id, d.title, d.kind, (d.content ?? "").length, d.userId, d.createdAt.toISOString());
    }
  }

  await client.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
