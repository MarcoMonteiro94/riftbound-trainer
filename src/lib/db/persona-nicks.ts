/**
 * O nick de cada persona mora só na tabela `personas` (#1467). Recebe o `db`
 * como argumento, como os outros repositórios.
 */

import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { personas } from "./schema";
import { isMissingPersonaSchemaError } from "./schema-compat";

/** Nick por id; `null` sem a migration 0016. */
export async function listPersonaNicks(
  db: NodePgDatabase<Record<string, unknown>>,
): Promise<Record<string, string> | null> {
  try {
    const rows = await db.select({ id: personas.id, nick: personas.nick }).from(personas);
    return Object.fromEntries(rows.map((row) => [row.id, row.nick]));
  } catch (error) {
    if (isMissingPersonaSchemaError(error)) return null;
    throw error;
  }
}
