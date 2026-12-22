/**
 * Compatibilidade de leitura durante o intervalo entre o deploy do código e a
 * aplicação de uma migration nova (#1316): o site é publicado antes da
 * migration de personas. Consultas que citam `personas` ou as colunas
 * `p1_persona_id`/`p2_persona_id` tentam o caminho novo e, se o Postgres
 * responder que a tabela/coluna ainda não existe, repetem a leitura no
 * caminho legado (comportamento atual), sem erro para o jogador.
 */

const MISSING_SCHEMA_CODES = new Set(["42P01", "42703"]);

interface CodedError {
  readonly code?: unknown;
  readonly message?: unknown;
  readonly cause?: unknown;
}

function errorChain(error: unknown): CodedError[] {
  const chain: CodedError[] = [];
  let current: unknown = error;
  for (let depth = 0; depth < 6 && typeof current === "object" && current !== null; depth += 1) {
    chain.push(current as CodedError);
    current = (current as CodedError).cause;
  }
  return chain;
}

/** True for an undefined `personas` relation/column in Postgres (or Drizzle wrapper). */
export function isMissingPersonaSchemaError(error: unknown): boolean {
  for (const entry of errorChain(error)) {
    const code = typeof entry.code === "string" ? entry.code : null;
    const message = typeof entry.message === "string" ? entry.message : "";
    if (code !== null && MISSING_SCHEMA_CODES.has(code)) {
      return /persona/i.test(message);
    }
    if (
      /relation "personas" does not exist|column "[^"]*persona[^"]*" does not exist/i.test(message)
    ) {
      return true;
    }
  }
  return false;
}
