import { config } from "dotenv";
config({ path: ".env.local" });

import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { eq } from "drizzle-orm";
import { user } from "../lib/db/schema";

async function main() {
  const client = postgres(process.env.POSTGRES_URL ?? "", { max: 1 });
  const db = drizzle(client);

  const id = process.argv[2];
  if (!id) {
    throw new Error("usage: tsx scripts/find-user.ts <userId>");
  }

  const [u] = await db.select().from(user).where(eq(user.id, id));
  console.log("user: %j", u ? { id: u.id, email: u.email, isAnonymous: u.isAnonymous, createdAt: u.createdAt.toISOString() } : null);

  await client.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
