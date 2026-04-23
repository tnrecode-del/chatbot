import { config } from "dotenv";
config({ path: ".env.local" });

import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { like, sql } from "drizzle-orm";
import { user } from "../lib/db/schema";

async function main() {
  const client = postgres(process.env.POSTGRES_URL ?? "", { max: 1 });
  const db = drizzle(client);

  const total = await db.select({ count: sql<number>`count(*)::int` }).from(user).where(like(user.email, "guest-%"));
  console.log("total guest users: %d", total[0].count);

  const recent = await db.select({ count: sql<number>`count(*)::int` }).from(user).where(sql`"email" like 'guest-%' AND "createdAt" > now() - interval '1 hour'`);
  console.log("guest users in last hour: %d", recent[0].count);

  await client.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
