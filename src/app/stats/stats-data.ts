/**
 * `/stats` do meta (#1290): contrato do cliente com `/api/stats/meta` e
 * `/api/stats/meta/legend`, parse/validação dos filtros da URL, construção de
 * links, cache local para o estado offline e formatação determinística.
 * Puro quanto a dados: nenhuma conta, UUID ou regra de agregação duplicada.
 */
import { z } from "zod";
import { globalStatsModeSchema, type GlobalStatsMode } from "@/lib/stats/global";
import {
  metaLegendDetailSchema,
  metaOverviewSchema,
  type MetaLegendDetail,
  type MetaOverview,
  type MetaPopularDeck,
} from "@/lib/stats/meta-contract";
import { statsPeriodSchema, statsSeasonSchema, type StatsPeriod } from "@/lib/stats/period";
import { formatDeckText, type DeckList } from "@/lib/sim/cards";

export const META_TABS = ["tier", "legend", "matchups"] as const;
export type MetaTab = (typeof META_TABS)[number];
export const DEFAULT_META_TAB: MetaTab = "tier";

export interface MetaStatsFilters {
  readonly tab: MetaTab;
  readonly mode: GlobalStatsMode;
  readonly period: StatsPeriod;
  /** Temporada explícita da URL/API; `null` deixa o servidor usar a atual. */
  readonly season: string | null;
  /** Legend escolhida na URL; `null` usa a mais jogada como fallback. */
  readonly legend: string | null;
}

export const DEFAULT_META_FILTERS: MetaStatsFilters = {
  tab: DEFAULT_META_TAB,
  mode: "ranked",
  period: "season",
  season: null,
  legend: null,
};

export interface MetaQueryReader {
  get(name: string): string | null;
}

export type MetaQueryParse =
  | { readonly ok: true; readonly value: MetaStatsFilters }
  | { readonly ok: false; readonly field: "period" | "season" | "mode"; readonly error: string };

/**
 * Lê `tab`, `mode`, `period`, `season` e `legend` da URL. Período, modo e
 * temporada são validados com os schemas de `src/lib/stats`; aba desconhecida
 * cai na Tier list e Legend vazia é ignorada. Nunca aceita parâmetros extras
 * (como `accountId`).
 */
export function parseMetaStatsQueryParams(params: MetaQueryReader): MetaQueryParse {
  const rawPeriod = params.get("period");
  let period: StatsPeriod = DEFAULT_META_FILTERS.period;
  if (rawPeriod !== null) {
    const parsed = statsPeriodSchema.safeParse(rawPeriod);
    if (!parsed.success) {
      return {
        ok: false,
        field: "period",
        error: parsed.error.issues[0]?.message ?? "Period must be one of: 7d, 30d, season, all.",
      };
    }
    period = parsed.data;
  }

  const rawSeason = params.get("season");
  let season: string | null = null;
  if (rawSeason !== null) {
    const parsed = statsSeasonSchema.safeParse(rawSeason);
    if (!parsed.success) {
      return {
        ok: false,
        field: "season",
        error: parsed.error.issues[0]?.message ?? "Season must use YYYY-MM (for example 2026-12).",
      };
    }
    season = parsed.data;
  }

  const rawMode = params.get("mode");
  let mode: GlobalStatsMode = DEFAULT_META_FILTERS.mode;
  if (rawMode !== null) {
    const parsed = globalStatsModeSchema.safeParse(rawMode);
    if (!parsed.success) {
      return {
        ok: false,
        field: "mode",
        error: parsed.error.issues[0]?.message ?? "Mode must be one of: all, casual, ranked.",
      };
    }
    mode = parsed.data;
  }

  const rawLegend = params.get("legend");
  const legend = rawLegend !== null && rawLegend.trim() !== "" ? rawLegend.trim() : null;

  const rawTab = params.get("tab");
  const tab: MetaTab =
    rawTab !== null && (META_TABS as readonly string[]).includes(rawTab)
      ? (rawTab as MetaTab)
      : rawTab === null && legend !== null
        ? "legend"
        : DEFAULT_META_TAB;

  return { ok: true, value: { tab, mode, period, season, legend } };
}

/** Chave dos dados de visão geral (filtros que a API entende; ignora aba/legend). */
export function overviewFiltersKey(filters: MetaStatsFilters): string {
  return `${filters.mode}|${filters.period}|${filters.period === "season" ? (filters.season ?? "") : ""}`;
}

/** Chave da resposta de detalhe da Legend. */
export function detailFiltersKey(filters: MetaStatsFilters, legend: string): string {
  return `${overviewFiltersKey(filters)}|${legend}`;
}

/** URL canônica da tela: aba, modo, período, temporada e Legend quando diferentes do padrão. */
export function filtersSearch(filters: MetaStatsFilters): string {
  const params = new URLSearchParams();
  if (filters.tab !== DEFAULT_META_FILTERS.tab) params.set("tab", filters.tab);
  if (filters.mode !== DEFAULT_META_FILTERS.mode) params.set("mode", filters.mode);
  if (filters.period !== DEFAULT_META_FILTERS.period) params.set("period", filters.period);
  if (filters.period === "season" && filters.season !== null) params.set("season", filters.season);
  if (filters.legend !== null) params.set("legend", filters.legend);
  return params.toString();
}

export function filtersHref(filters: MetaStatsFilters): string {
  const query = filtersSearch(filters);
  return query === "" ? "/stats" : `/stats?${query}`;
}

function filterParams(filters: MetaStatsFilters): URLSearchParams {
  const params = new URLSearchParams();
  params.set("period", filters.period);
  params.set("mode", filters.mode);
  if (filters.period === "season" && filters.season !== null) params.set("season", filters.season);
  return params;
}

/** GET /api/stats/meta?period=&mode=&season= */
export function overviewApiUrl(filters: MetaStatsFilters): string {
  return `/api/stats/meta?${filterParams(filters).toString()}`;
}

/** GET /api/stats/meta/legend?period=&mode=&season=&legend= */
export function legendApiUrl(filters: MetaStatsFilters, legend: string): string {
  const params = filterParams(filters);
  params.set("legend", legend);
  return `/api/stats/meta/legend?${params.toString()}`;
}

export class MetaStatsApiError extends Error {
  readonly status: number | null;

  constructor(message: string, status: number | null = null) {
    super(message);
    this.name = "MetaStatsApiError";
    this.status = status;
  }
}

export function isAbortError(error: unknown): boolean {
  return error instanceof DOMException
    ? error.name === "AbortError"
    : error !== null &&
        typeof error === "object" &&
        "name" in error &&
        (error as { name?: unknown }).name === "AbortError";
}

async function fetchJson(url: string, signal?: AbortSignal): Promise<unknown> {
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
    throw new MetaStatsApiError("Could not reach the server.", null);
  }
  if (!response.ok) {
    throw new MetaStatsApiError(
      response.status === 401 ? "The session expired." : "The request failed.",
      response.status,
    );
  }
  try {
    return await response.json();
  } catch {
    throw new MetaStatsApiError("The server returned an invalid response.", response.status);
  }
}

export async function fetchMetaOverview(
  filters: MetaStatsFilters,
  signal?: AbortSignal,
): Promise<MetaOverview> {
  const raw = await fetchJson(overviewApiUrl(filters), signal);
  const parsed = metaOverviewSchema.safeParse(raw);
  if (!parsed.success) {
    throw new MetaStatsApiError("The stats response didn't match the contract.", 200);
  }
  return parsed.data;
}

export async function fetchMetaLegendDetail(
  filters: MetaStatsFilters,
  legend: string,
  signal?: AbortSignal,
): Promise<MetaLegendDetail> {
  const raw = await fetchJson(legendApiUrl(filters, legend), signal);
  const parsed = metaLegendDetailSchema.safeParse(raw);
  if (!parsed.success) {
    throw new MetaStatsApiError("The stats response didn't match the contract.", 200);
  }
  return parsed.data;
}

/* ---------- cache local (estado offline) ---------- */

export const META_CACHE_PREFIX = "riftbound.stats.meta.v1";
const cachedOverviewSchema = z.object({ data: metaOverviewSchema, cachedAt: z.number().finite() });
const cachedDetailSchema = z.object({
  data: metaLegendDetailSchema,
  cachedAt: z.number().finite(),
});

export interface CachedMetaOverview {
  readonly data: MetaOverview;
  readonly cachedAt: number;
}

export interface CachedMetaDetail {
  readonly data: MetaLegendDetail;
  readonly cachedAt: number;
}

export function overviewCacheKey(filters: MetaStatsFilters): string {
  return `${META_CACHE_PREFIX}.overview.${overviewFiltersKey(filters)}`;
}

export function detailCacheKey(filters: MetaStatsFilters, legend: string): string {
  return `${META_CACHE_PREFIX}.detail.${detailFiltersKey(filters, legend)}`;
}

function readCache<T>(key: string, schema: z.ZodType<T>): T | null {
  try {
    if (typeof window === "undefined") return null;
    const raw = window.localStorage.getItem(key);
    if (raw === null) return null;
    const parsed = schema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function writeCache(key: string, value: unknown): void {
  try {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Quota or private mode: the screen still works online.
  }
}

export function readCachedOverview(filters: MetaStatsFilters): CachedMetaOverview | null {
  return readCache(overviewCacheKey(filters), cachedOverviewSchema);
}

export function writeCachedOverview(filters: MetaStatsFilters, data: MetaOverview): void {
  writeCache(overviewCacheKey(filters), { data, cachedAt: Date.now() });
}

export function readCachedDetail(
  filters: MetaStatsFilters,
  legend: string,
): CachedMetaDetail | null {
  return readCache(detailCacheKey(filters, legend), cachedDetailSchema);
}

export function writeCachedDetail(filters: MetaStatsFilters, data: MetaLegendDetail): void {
  writeCache(detailCacheKey(filters, data.legend), { data, cachedAt: Date.now() });
}

/* ---------- textos e formatos ---------- */

const MODE_LABELS: Readonly<Record<GlobalStatsMode, string>> = {
  ranked: "Ranked",
  casual: "Casual",
  all: "All modes",
};

const PERIOD_LABELS: Readonly<Record<StatsPeriod, string>> = {
  "7d": "Last 7 days",
  "30d": "Last 30 days",
  season: "This season",
  all: "All time",
};

export function modeFilterLabel(mode: GlobalStatsMode): string {
  return MODE_LABELS[mode];
}

export function periodFilterLabel(period: StatsPeriod): string {
  return PERIOD_LABELS[period];
}

const CLOCK_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

/**
 * "today at 10:31" no mesmo dia UTC; nos outros dias "Mar 22, 10:31" e, quando
 * o ano difere do atual, "Mar 22, 2031, 10:31".
 */
export function formatUpdatedClock(iso: string, now: number = Date.now()): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  const date = new Date(ms);
  const today = new Date(now);
  const sameDay =
    date.getUTCFullYear() === today.getUTCFullYear() &&
    date.getUTCMonth() === today.getUTCMonth() &&
    date.getUTCDate() === today.getUTCDate();
  const time = `${String(date.getUTCHours()).padStart(2, "0")}:${String(date.getUTCMinutes()).padStart(2, "0")}`;
  if (sameDay) return `today at ${time}`;
  const month = CLOCK_MONTHS[date.getUTCMonth()] ?? "";
  const day = date.getUTCDate();
  const year = date.getUTCFullYear() === today.getUTCFullYear() ? "" : `, ${date.getUTCFullYear()}`;
  return `${month} ${day}${year}, ${time}`;
}

/** "Annie - Dark Child" → nome curto e epíteto ("Annie", "Dark Child"). */
export function splitLegendName(name: string): { readonly name: string; readonly epithet: string } {
  const index = name.indexOf(" - ");
  if (index === -1) return { name, epithet: "" };
  return { name: name.slice(0, index), epithet: name.slice(index + 3) };
}

/** Nome de carta na grade do protótipo: "Annie - Fiery" → "Annie · Fiery". */
export function displayCardName(name: string): string {
  return name.includes(" - ") ? name.replace(" - ", " · ") : name;
}

/**
 * Lista de carta no formato do deck builder a partir de um deck popular da
 * API; "Open in deck builder" carrega exatamente esta lista no editor.
 */
export function popularDeckList(legend: string, deck: MetaPopularDeck): DeckList {
  const battlefields: string[] = [];
  for (const entry of deck.battlefields) {
    const copies = Math.max(1, entry.copies);
    for (let index = 0; index < copies; index += 1) battlefields.push(entry.card);
  }
  return {
    legend,
    champion: deck.champion,
    mainDeck: deck.main.map((entry) => ({ name: entry.card, count: entry.copies })),
    runes: deck.runes.map((entry) => ({ name: entry.card, count: entry.copies })),
    battlefields,
  };
}

export function deckBuilderHref(legend: string, deck: MetaPopularDeck): string {
  const text = formatDeckText(popularDeckList(legend, deck));
  return `/decks/new?list=${encodeURIComponent(text)}`;
}
