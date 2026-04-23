import { config } from "dotenv";
import postgres from "postgres";

config({ path: ".env.local" });

const run = async () => {
  if (!process.env.POSTGRES_URL) {
    console.error("POSTGRES_URL not defined");
    process.exit(1);
  }

  const sql = postgres(process.env.POSTGRES_URL, { max: 1 });

  console.log("Dropping schema public ...");
  await sql.unsafe("DROP SCHEMA IF EXISTS public CASCADE;");
  console.log("Dropping schema drizzle (migration tracker) ...");
  await sql.unsafe("DROP SCHEMA IF EXISTS drizzle CASCADE;");
  console.log("Recreating schema public ...");
  await sql.unsafe("CREATE SCHEMA public;");
  console.log("Granting default privileges ...");
  await sql.unsafe("GRANT ALL ON SCHEMA public TO public;");

  await sql.end();
  console.log("Done.");
  process.exit(0);
};

run().catch((err) => {
  console.error("Drop failed:", err);
  process.exit(1);
});
