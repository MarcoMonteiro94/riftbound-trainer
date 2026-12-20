import { config } from "dotenv";
import { defineConfig } from "drizzle-kit";
import { databaseUrlFor } from "./src/lib/db/connection";

config({ path: ".env.local" });

export default defineConfig({
  schema: "./src/lib/db/schema.ts",
  out: "./supabase/migrations",
  dialect: "postgresql",
  dbCredentials: {
    url:
      databaseUrlFor(process.env, "migrations") ??
      "postgresql://postgres:postgres@127.0.0.1:55422/postgres",
  },
  schemaFilter: ["public"],
});
