import { config } from "dotenv";
config({ path: ".env.local" });

import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { desc } from "drizzle-orm";
import { chat } from "../lib/db/schema";

async function main() {
  const client = postgres(process.env.POSTGRES_URL ?? "", { max: 1 });
  const db = drizzle(client);

  const chats = await db.select().from(chat).orderBy(desc(chat.createdAt)).limit(10);
  console.log("recent chats: %d", chats.length);
  for (const c of chats) {
    console.log("  id=%s title=%j userId=%s createdAt=%s", c.id, c.title, c.userId, c.createdAt.toISOString());
  }

  await client.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
