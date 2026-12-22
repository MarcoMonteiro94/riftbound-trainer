import { config } from "dotenv";
import { defineConfig } from "drizzle-kit";
import { databaseUrlFor, drizzlePostgresCredentials } from "./src/lib/db/connection";

config({ path: ".env.local" });

const databaseUrl =
  databaseUrlFor(process.env, "migrations") ??
  "postgresql://postgres:postgres@127.0.0.1:55422/postgres";

export default defineConfig({
  schema: "./src/lib/db/schema.ts",
  out: "./supabase/migrations",
  dialect: "postgresql",
  dbCredentials: drizzlePostgresCredentials(databaseUrl),
  schemaFilter: ["public"],
});
