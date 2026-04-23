import { config } from "dotenv";
config({ path: ".env.local" });

import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { desc } from "drizzle-orm";
import { user } from "../lib/db/schema";

async function main() {
  const client = postgres(process.env.POSTGRES_URL ?? "", { max: 1 });
  const db = drizzle(client);

  const users = await db.select().from(user).orderBy(desc(user.createdAt)).limit(10);
  console.log("recent users: %d", users.length);
  for (const u of users) {
    console.log("  id=%s email=%s isAnonymous=%s createdAt=%s", u.id, u.email, u.isAnonymous, u.createdAt.toISOString());
  }

  await client.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
