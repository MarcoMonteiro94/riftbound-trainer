/**
 * `/you` (#1101, #1311): filtros da URL e contrato do cliente com
 * `/api/me/stats`, `/api/me/matches` e `/api/me/matches/[id]`. Puro: sem React
 * nem banco.
 *
 * As respostas passam por Zod com projeção explícita: campo fora do contrato
 * (e-mail, accountId, lista de cartas) é descartado e nunca chega ao DOM.
 */
import { z } from "zod";
import { SEASON_PATTERN } from "@/lib/sim/online/ranked";

export const YOU_MODES = ["all", "ranked", "casual"] as const;
export type YouMode = (typeof YOU_MODES)[number];
export const YOU_SEASON_ALL = "all";

export const YOU_MODE_ERROR = "Mode must be All, Casual or Ranked.";
export const YOU_SEASON_ERROR = "Season must be All time or a month like 2026-12.";

export interface YouFilters {
  readonly mode: YouMode;
  /** `YYYY-MM` ou `all`. */
  readonly season: string;
  /** Slug da Legend que filtra as partidas; vazio sem filtro. */
  readonly legend: string;
}

export const defaultFilters = (currentSeason: string): YouFilters => ({
  mode: "all",
  season: currentSeason,
  legend: "",
});

export interface ParamsReader {
  get(name: string): string | null;
}

export type YouFiltersParse =
  | { readonly ok: true; readonly value: YouFilters }
  | { readonly ok: false; readonly error: string };

const modeSchema = z.enum(YOU_MODES);

/** Lê `mode`, `season` e `legend`; ausentes usam o padrão, o resto é ignorado. */
export function parseYouFilters(params: ParamsReader, currentSeason: string): YouFiltersParse {
  const mode = modeSchema.safeParse(params.get("mode") ?? "all");
  if (!mode.success) return { ok: false, error: YOU_MODE_ERROR };
  const season = params.get("season") ?? currentSeason;
  if (season !== YOU_SEASON_ALL && !SEASON_PATTERN.test(season)) {
    return { ok: false, error: YOU_SEASON_ERROR };
  }
  return { ok: true, value: { mode: mode.data, season, legend: params.get("legend") ?? "" } };
}

/** Href de `/you` com os filtros; os padrões ficam fora da URL. */
export function youHref(filters: YouFilters, currentSeason: string): string {
  const params = new URLSearchParams();
  if (filters.mode !== "all") params.set("mode", filters.mode);
  if (filters.season !== currentSeason) params.set("season", filters.season);
  if (filters.legend !== "") params.set("legend", filters.legend);
  return params.size === 0 ? "/you" : `/you?${params.toString()}`;
}

export function statsApiUrl(filters: Pick<YouFilters, "mode" | "season">): string {
  return `/api/me/stats?${new URLSearchParams({ mode: filters.mode, season: filters.season })}`;
}

export interface MatchPageOptions {
  readonly limit: number;
  /** Nome canônico da Legend (não o slug). */
  readonly legend?: string | null;
  readonly cursor?: string | null;
}

export function matchesApiUrl(
  filters: Pick<YouFilters, "mode" | "season">,
  { limit, legend, cursor }: MatchPageOptions,
): string {
  const params = new URLSearchParams({ mode: filters.mode, season: filters.season });
  if (legend) params.set("legend", legend);
  params.set("limit", String(limit));
  if (cursor) params.set("cursor", cursor);
  return `/api/me/matches?${params.toString()}`;
}

export function matchDetailPath(matchId: string): string {
  return `/you/matches/${encodeURIComponent(matchId)}`;
}

/** Tela do replay de uma partida online (#1424/#1425). */
export function matchReplayPath(matchId: string): string {
  return `${matchDetailPath(matchId)}/replay`;
}

/** Tela do replay de uma partida de treino contra o bot (#1424/#1425). */
export function trainingReplayPath(id: string): string {
  return `/play/replay/${encodeURIComponent(id)}`;
}

const count = z.number().int().min(0);
const resultSchema = z.enum(["win", "loss"]);
const totalsSchema = z.object({ games: count, wins: count, losses: count });

const statsSchema = z.object({
  season: z.string().min(1),
  seasonEndsAt: z.string().min(1).optional(),
  seasons: z.array(z.string()),
  totals: totalsSchema,
  streak: z.object({ kind: resultSchema, length: z.number().int().min(1) }).nullable(),
  last10: z.array(resultSchema),
  legends: z.array(totalsSchema.extend({ legend: z.string(), lastDeckName: z.string() })),
  ranked: totalsSchema
    .extend({
      season: z.string(),
      position: z.number().int().min(1),
      points: z.number(),
      peak: z.number(),
      final: z.boolean(),
    })
    .nullable(),
  points: z.array(
    z.object({
      id: z.string(),
      season: z.string(),
      date: z.string(),
      before: z.number(),
      after: z.number(),
      result: resultSchema,
      yourLegend: z.string().nullable(),
      opponentLegend: z.string().nullable(),
      opponentName: z.string().nullable(),
    }),
  ),
  previous: z
    .object({
      season: z.string(),
      position: z.number().nullable(),
      points: z.number().nullable(),
      peak: z.number().nullable(),
      totals: totalsSchema,
      last10: z.array(resultSchema),
    })
    .nullable(),
});

export type UserStats = z.infer<typeof statsSchema>;
export type UserSeasonPoint = UserStats["points"][number];
export type UserRanked = NonNullable<UserStats["ranked"]>;

const matchItemSchema = z.object({
  matchId: z.string().min(1),
  mode: z.enum(["casual", "ranked"]),
  result: resultSchema,
  opponent: z.object({ displayName: z.string(), legend: z.string().optional() }).nullable(),
  yourDeck: z.object({
    name: z.string(),
    legend: z.string(),
    champion: z.string(),
    source: z.enum(["starter", "saved", "custom"]).optional(),
  }),
  opponentDeck: z.object({ legend: z.string(), champion: z.string() }),
  durationMs: z.number().finite().min(0),
  startedAt: z.string().min(1),
  finishedAt: z.string().min(1),
  reason: z.enum(["concede", "victory"]),
  ratingDelta: z.number().nullable(),
  season: z.string().min(1),
  score: z.object({ you: count, opponent: count }).nullable(),
  turns: count.nullable(),
  hasReplay: z.boolean(),
});

const matchPageSchema = z.object({
  items: z.array(matchItemSchema),
  nextCursor: z.string().nullable(),
});

const pairSchema = z.object({ before: z.number(), after: z.number() });

const matchDetailSchema = matchItemSchema.extend({
  ratings: z.object({ you: pairSchema, opponent: pairSchema }).nullable(),
  details: z
    .object({
      firstPlayer: z.enum(["you", "opponent"]),
      battlefields: z.object({ you: z.string().nullable(), opponent: z.string().nullable() }),
      openingHand: z.array(z.string()),
      mulliganCount: count,
      points: pairSchema.nullable(),
      deckExists: z.boolean(),
    })
    .nullable(),
});

export type UserMatchItem = z.infer<typeof matchItemSchema>;
export type UserMatchPage = z.infer<typeof matchPageSchema>;
export type UserMatchDetail = z.infer<typeof matchDetailSchema>;

/** Erro de API com o status HTTP (401 é sessão expirada, 404 partida alheia). */
export class YouApiError extends Error {
  readonly status: number | null;

  constructor(message: string, status: number | null = null) {
    super(message);
    this.name = "YouApiError";
    this.status = status;
  }
}

export function isAbortError(error: unknown): boolean {
  return (
    error !== null &&
    typeof error === "object" &&
    "name" in error &&
    (error as { name?: unknown }).name === "AbortError"
  );
}

async function request<T>(url: string, schema: z.ZodType<T>, signal?: AbortSignal): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      credentials: "same-origin",
      cache: "no-store",
      headers: { Accept: "application/json" },
      signal,
    });
  } catch (error) {
    if (isAbortError(error)) throw error;
    throw new YouApiError("Could not reach the server.", null);
  }
  if (!response.ok) throw new YouApiError("The request failed.", response.status);
  let body: unknown;
  try {
    body = await response.json();
  } catch (error) {
    if (isAbortError(error)) throw error;
    throw new YouApiError("The server returned an invalid response.", response.status);
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new YouApiError("The response didn't match the contract.", response.status);
  }
  return parsed.data;
}

export function fetchUserStats(filters: YouFilters, signal?: AbortSignal): Promise<UserStats> {
  return request(statsApiUrl(filters), statsSchema, signal);
}

export function fetchUserMatches(
  filters: Pick<YouFilters, "mode" | "season">,
  options: MatchPageOptions,
  signal?: AbortSignal,
): Promise<UserMatchPage> {
  return request(matchesApiUrl(filters, options), matchPageSchema, signal);
}

/** Última partida de qualquer filtro (Legend do cartão sem partidas no recorte). */
export async function fetchLastMatch(signal?: AbortSignal): Promise<UserMatchItem | null> {
  const page = await request("/api/me/matches?limit=1", matchPageSchema, signal);
  return page.items[0] ?? null;
}

export function fetchUserMatchDetail(
  matchId: string,
  signal?: AbortSignal,
): Promise<UserMatchDetail> {
  return request(`/api/me/matches/${encodeURIComponent(matchId)}`, matchDetailSchema, signal);
}
