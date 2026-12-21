/**
 * Limites de leitura para páginas e login (#1062): mesmo que um pooler ou uma
 * conexão aquecida trave, a leitura falha em poucos segundos e o chamador cai
 * no fallback (starters/unavailable, profile null) em vez de pendurar o stream.
 *
 * O `query_timeout` do postgres.js já cancela a query e recicla a conexão; este
 * deadline é a última barreira no código da aplicação. Erros transitórios
 * (conexão morta/query cancelada) ganham um retry curto, sem repetir timeouts
 * do deadline nem erros de configuração.
 */

export const DB_READ_TIMEOUT_MS = 4000;
export const DB_READ_RETRY_DELAY_MS = 100;
export const DB_READ_MIN_RETRY_BUDGET_MS = 250;

export class DatabaseTimeoutError extends Error {
  constructor(label: string, timeoutMs: number) {
    super(`${label} timed out after ${timeoutMs}ms`);
    this.name = "DatabaseTimeoutError";
  }
}

function codesOf(error: unknown): string[] {
  const codes: string[] = [];
  let current: unknown = error;
  for (let depth = 0; depth < 5 && typeof current === "object" && current !== null; depth++) {
    const record = current as { code?: unknown; name?: unknown; cause?: unknown };
    if (typeof record.code === "string") codes.push(record.code);
    else if (typeof record.name === "string") codes.push(record.name);
    current = record.cause;
  }
  return codes;
}

const TRANSIENT_DB_CODES = new Set([
  "QUERY_TIMEOUT",
  "QUEUE_TIMEOUT",
  "CONNECTION_CLOSED",
  "CONNECTION_ENDED",
  "CONNECTION_TIMEOUT",
  "CONNECTION_DESTROYED",
  "CANCEL_UNANSWERED",
  "ECONNRESET",
  "ECONNREFUSED",
  "ETIMEDOUT",
  "ENOTFOUND",
  "EAI_AGAIN",
  "EPIPE",
  "57P01",
  "57P02",
  "57P03",
  "53300",
]);

/** A stale warm connection / cancelled query is worth one short retry; config errors are not. */
export function isTransientDatabaseError(error: unknown): boolean {
  // Drizzle wraps the postgres.js error in DrizzleQueryError.cause, so walk the chain.
  return codesOf(error).some((code) => TRANSIENT_DB_CODES.has(code) || code.startsWith("08"));
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Runs database reads one after another so only one query is in flight on the
 * client at a time. The app serverless client uses `max: 1` (#1066): starting
 * several queries with `Promise.all` makes every query's `query_timeout` timer
 * tick while it waits in the pool queue; one timeout cancels the query and can
 * destroy the single connection, failing every queued read (#1109). Emitting
 * each read only after the previous one settles gives it the full timeout
 * budget instead. Callers still wrap the whole sequence in `readWithDeadline`.
 */
export async function readSequential<const T extends readonly (() => Promise<unknown>)[]>(
  tasks: T,
): Promise<{ -readonly [K in keyof T]: Awaited<ReturnType<T[K]>> }> {
  const results: unknown[] = [];
  for (const task of tasks) results.push(await task());
  return results as { -readonly [K in keyof T]: Awaited<ReturnType<T[K]>> };
}

export function withTimeout<T>(task: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new DatabaseTimeoutError(label, timeoutMs));
    }, timeoutMs);
    task.then(
      (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

export interface ReadDeadlineOptions {
  readonly timeoutMs?: number;
  readonly retryDelayMs?: number;
  readonly label?: string;
}

/**
 * Runs a database read under a total deadline. A transient driver error (stale
 * connection, query timeout) is retried once after a short delay when the
 * remaining budget allows; the caller still gets a rejection at `timeoutMs`.
 */
export async function readWithDeadline<T>(
  run: () => Promise<T>,
  options: ReadDeadlineOptions = {},
): Promise<T> {
  const timeoutMs = options.timeoutMs ?? DB_READ_TIMEOUT_MS;
  const retryDelayMs = options.retryDelayMs ?? DB_READ_RETRY_DELAY_MS;
  const label = options.label ?? "Database read";
  const started = Date.now();

  const work = (async () => {
    try {
      return await run();
    } catch (error) {
      if (!isTransientDatabaseError(error)) throw error;
      const remaining = timeoutMs - (Date.now() - started);
      if (remaining <= retryDelayMs + DB_READ_MIN_RETRY_BUDGET_MS) throw error;
      await sleep(retryDelayMs);
      return await run();
    }
  })();

  return withTimeout(work, timeoutMs, label);
}
