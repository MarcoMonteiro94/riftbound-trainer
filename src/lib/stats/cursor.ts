/**
 * Cursor keyset estável para o histórico paginado (#1044/S3).
 *
 * Ordem canônica: `finished_at desc, match_id desc`. O cursor carrega o par
 * `(finishedAt, matchId)` do último item devolvido, codificado em base64url
 * opaco (`{ v: 1, t, m }`). A próxima página pede os itens estritamente
 * anteriores na ordem:
 *
 *   finished_at < t OR (finished_at = t AND match_id < m)
 *
 * Assim empates de `finished_at` não duplicam nem pulam (o desempate por
 * `match_id` fecha a ordem total). O cursor só carrega a chave da linha pedida
 * pelo próprio usuário — nunca conta, e-mail, nome ou outro dado sensível — e
 * não substitui autorização.
 */
import { z } from "zod";
import { compareText, sortMatchesNewestFirst } from "./order";
import type { StatsMatchKey } from "./types";

export const CURSOR_VERSION = 1;
export const CURSOR_ERROR = "Invalid cursor.";
export const MIN_CURSOR_TIMESTAMP = 0;
/** Last millisecond of year 9999 (ISO year 0001..9999 accepted by Postgres/Drizzle). */
export const MAX_CURSOR_TIMESTAMP = Date.UTC(9999, 11, 31, 23, 59, 59, 999);
export const MAX_MATCH_ID_LENGTH = 128;
export const MAX_CURSOR_LENGTH = 512;
export const DEFAULT_PAGE_LIMIT = 20;
export const MAX_PAGE_LIMIT = 100;
export const PAGE_LIMIT_ERROR = "Limit must be a whole number from 1 to 100.";

export type MatchCursor = StatsMatchKey;

export class StatsCursorError extends Error {
  readonly code = "invalid_cursor" as const;

  constructor(message: string = CURSOR_ERROR) {
    super(message);
    this.name = "StatsCursorError";
  }
}

const cursorPayloadSchema = z
  .object({
    v: z.literal(CURSOR_VERSION),
    t: z
      .number()
      .refine(
        (value) =>
          Number.isSafeInteger(value) &&
          value >= MIN_CURSOR_TIMESTAMP &&
          value <= MAX_CURSOR_TIMESTAMP,
        {
          message: "t must be a non-negative integer timestamp within years 0001..9999",
        },
      ),
    m: z
      .string()
      .min(1, "m must not be empty")
      .max(MAX_MATCH_ID_LENGTH, "m is too long")
      .refine((value) => value.trim().length > 0, "m must not be blank")
      .refine(
        (value) => !/[\u0000-\u001f\u007f]/.test(value),
        "m must not contain control characters",
      ),
  })
  .strict();

/** Valida um cursor decodificado; lança `StatsCursorError` se inválido. */
export function validateMatchCursor(cursor: StatsMatchKey): void {
  if (cursor === null || typeof cursor !== "object") {
    throw new StatsCursorError(CURSOR_ERROR);
  }
  const parsed = cursorPayloadSchema.safeParse({
    v: CURSOR_VERSION,
    t: cursor.finishedAt,
    m: cursor.matchId,
  });
  if (!parsed.success) throw new StatsCursorError(CURSOR_ERROR);
}

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(value: string): string {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new StatsCursorError(CURSOR_ERROR);
  if (value.length % 4 === 1) throw new StatsCursorError(CURSOR_ERROR);
  const padded =
    value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (value.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

/** Codifica `(finishedAt, matchId)` num cursor opaco e URL-safe. */
export function encodeMatchCursor(cursor: MatchCursor): string {
  validateMatchCursor(cursor);
  return toBase64Url(
    JSON.stringify({ v: CURSOR_VERSION, t: cursor.finishedAt, m: cursor.matchId }),
  );
}

/** Decodifica e valida um cursor; qualquer erro vira `StatsCursorError`. */
export function decodeMatchCursor(raw: string): MatchCursor {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > MAX_CURSOR_LENGTH) {
    throw new StatsCursorError(CURSOR_ERROR);
  }
  try {
    const text = fromBase64Url(raw);
    const json: unknown = JSON.parse(text);
    const parsed = cursorPayloadSchema.safeParse(json);
    if (!parsed.success) throw new StatsCursorError(CURSOR_ERROR);
    return { finishedAt: parsed.data.t, matchId: parsed.data.m };
  } catch (error) {
    if (error instanceof StatsCursorError) throw error;
    throw new StatsCursorError(CURSOR_ERROR);
  }
}

export type CursorParse =
  | { readonly ok: true; readonly cursor: MatchCursor | null }
  | { readonly ok: false; readonly error: string };

/** Cursor ausente (`null`/`undefined`) = primeira página; string inválida = erro. */
export function parseMatchCursor(raw: string | null | undefined): CursorParse {
  if (raw === null || raw === undefined) return { ok: true, cursor: null };
  try {
    return { ok: true, cursor: decodeMatchCursor(raw) };
  } catch {
    return { ok: false, error: CURSOR_ERROR };
  }
}

/** `true` quando `row` vem depois de `cursor` na ordem mais recente primeiro. */
export function isOlderThanCursor(row: StatsMatchKey, cursor: MatchCursor): boolean {
  if (row.finishedAt !== cursor.finishedAt) return row.finishedAt < cursor.finishedAt;
  return compareText(row.matchId, cursor.matchId) < 0;
}

export function cursorFromRow(row: StatsMatchKey): MatchCursor {
  return { finishedAt: row.finishedAt, matchId: row.matchId };
}

export const pageLimitSchema = z
  .string()
  .regex(/^\d+$/, PAGE_LIMIT_ERROR)
  .transform((value) => Number(value))
  .pipe(
    z.number().int(PAGE_LIMIT_ERROR).min(1, PAGE_LIMIT_ERROR).max(MAX_PAGE_LIMIT, PAGE_LIMIT_ERROR),
  );

export type PageLimitParse =
  { readonly ok: true; readonly value: number } | { readonly ok: false; readonly error: string };

/** Lê `limit` (default 20, 1..100) de uma query string. */
export function parsePageLimit(raw: string | null | undefined): PageLimitParse {
  if (raw === null || raw === undefined) return { ok: true, value: DEFAULT_PAGE_LIMIT };
  const parsed = pageLimitSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? PAGE_LIMIT_ERROR };
  }
  return { ok: true, value: parsed.data };
}

export interface PaginateOptions {
  readonly cursor?: MatchCursor | null;
  /** Itens por página (1..100); default 20. */
  readonly limit?: number;
}

export interface MatchPage<T> {
  readonly items: readonly T[];
  readonly nextCursor: MatchCursor | null;
  readonly hasMore: boolean;
}

/**
 * Pagina em memória pela mesma chave do keyset SQL (útil para testes e stores
 * em memória). Ordena uma cópia por `finished_at desc, match_id desc`, aplica o
 * cursor e devolve até `limit` itens; `nextCursor` é o cursor do último item
 * da página quando ainda há mais itens (senão `null`).
 */
export function paginateMatchHistory<T extends StatsMatchKey>(
  rows: readonly T[],
  options: PaginateOptions = {},
): MatchPage<T> {
  const limit = options.limit ?? DEFAULT_PAGE_LIMIT;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE_LIMIT) {
    throw new RangeError(PAGE_LIMIT_ERROR);
  }
  const cursor = options.cursor ?? null;
  if (cursor !== null) validateMatchCursor(cursor);
  const sorted = sortMatchesNewestFirst(rows);
  const eligible =
    cursor === null ? sorted : sorted.filter((row) => isOlderThanCursor(row, cursor));
  const items = eligible.slice(0, limit);
  const hasMore = eligible.length > limit;
  const last = items[items.length - 1];
  const nextCursor = hasMore && last !== undefined ? cursorFromRow(last) : null;
  return { items, nextCursor, hasMore };
}
