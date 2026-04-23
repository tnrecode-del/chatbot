import { config } from "dotenv";
config({ path: ".env.local" });

import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { eq, asc } from "drizzle-orm";
import { document } from "../lib/db/schema";

async function main() {
  const client = postgres(process.env.POSTGRES_URL ?? "", { max: 1 });
  const db = drizzle(client);

  const id = process.argv[2];
  if (!id) {
    throw new Error("usage: tsx scripts/test-get-doc.ts <docId>");
  }

  const docs = await db
    .select()
    .from(document)
    .where(eq(document.id, id))
    .orderBy(asc(document.createdAt));

  console.log("docs count: %d", docs.length);
  for (const d of docs) {
    console.log("  id=%s kind=%s contentLen=%d userId=%s", d.id, d.kind, (d.content ?? "").length, d.userId);
    console.log("  content preview: %s", (d.content ?? "").slice(0, 200));
  }

  await client.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
