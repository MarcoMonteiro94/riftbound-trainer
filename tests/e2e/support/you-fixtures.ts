/**
 * Respostas simuladas de `/api/me/*` para os estados de tela da #1311 que o
 * banco de teste não monta sem esforço. Uma lista de partidas é a fonte: os
 * números saem dela pelo mesmo recorte (modo, temporada, Legend) que a API usa.
 */
import type { Page, Route } from "@playwright/test";
import type { UserMatchDetail, UserMatchItem, UserStats } from "../../../src/app/you/you-data";
import { json, LONG_NAME, PAST_SEASON, SEASON, stubCardArt } from "./leaderboard-fixtures";

export { LONG_NAME, PAST_SEASON, SEASON };

export const ANNIE = "Annie - Dark Child";
export const JINX = "Jinx - Loose Cannon";
export const TEEMO = "Teemo - Swift Scout";
export const IRELIA = "Irelia - Blade Dancer";
export const ANNIE_SLUG = "annie-dark-child";
export const TEEMO_SLUG = "teemo-swift-scout";

const MINE = [
  { legend: ANNIE, deck: "Annie, Dark Child" },
  { legend: JINX, deck: "Jinx burn v3" },
  { legend: ANNIE, deck: "Annie, Dark Child" },
  { legend: TEEMO, deck: "Mushroom season" },
] as const;
const THEIRS = [IRELIA, "Sett - The Boss", "Azir - Emperor of the Sands"] as const;
const RIVALS = ["juke.box", LONG_NAME, "okafor", "mirella.deck", "Rook", "lua.nova"] as const;

export interface World {
  /** Mais recente primeiro. */
  readonly matches: readonly WorldMatch[];
  readonly position: number;
}

export interface WorldMatch extends UserMatchItem {
  readonly before: number | null;
  readonly after: number | null;
  readonly deckDeleted: boolean;
}

const NOW = Date.now();
const HOUR = 3_600_000;

/** Instante dentro do mês da temporada, nunca no futuro; `back` = partidas atrás. */
function when(season: string, back: number): number {
  const start = Date.parse(`${season}-01T12:00:00Z`);
  const [year, month] = season.split("-").map(Number);
  const end = Math.min(NOW - 60_000, Date.UTC(year!, month!, 1) - HOUR);
  const step = Math.min(7 * HOUR, Math.max(60_000, (end - start) / 80));
  return end - back * step;
}

interface SeasonPlan {
  readonly season: string;
  readonly ranked: number;
  /** Uma Casual a cada N partidas; 0 = nenhuma. */
  readonly casualEvery: number;
  /** Vence quando `index % lossEvery !== 0`; 0 = sempre. */
  readonly lossEvery: number;
  readonly gain?: number;
}

function seasonMatches(plan: SeasonPlan, seed: number): WorldMatch[] {
  const { season, ranked, casualEvery, lossEvery, gain = 14 } = plan;
  const total = ranked + (casualEvery === 0 ? 0 : Math.floor(ranked / (casualEvery - 1)));
  let points = 1500;
  const list: WorldMatch[] = [];
  for (let index = 0; index < total; index += 1) {
    const casual = casualEvery !== 0 && index % casualEvery === casualEvery - 1;
    const win = lossEvery === 0 || index % lossEvery !== lossEvery - 1;
    const delta = win ? gain : -11;
    const before = casual ? null : points;
    if (!casual) points += delta;
    const mine = MINE[index % MINE.length]!;
    const rival = RIVALS[index % RIVALS.length]!;
    const theirs = THEIRS[index % THEIRS.length]!;
    const finished = when(season, total - 1 - index);
    const minutes = 9 + (index % 17);
    list.push({
      matchId: `4${seed}000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
      mode: casual ? "casual" : "ranked",
      result: win ? "win" : "loss",
      opponent: { displayName: rival, legend: theirs },
      yourDeck: { name: mine.deck, legend: mine.legend, champion: mine.legend, source: "saved" },
      opponentDeck: { legend: theirs, champion: theirs },
      durationMs: minutes * 60_000,
      startedAt: new Date(finished - minutes * 60_000).toISOString(),
      finishedAt: new Date(finished).toISOString(),
      reason: "victory",
      ratingDelta: casual ? null : delta,
      season,
      score: { you: win ? 8 : 5, opponent: win ? 6 : 8 },
      turns: 7 + (index % 8),
      hasReplay: false,
      before,
      after: casual ? null : points,
      deckDeleted: false,
    });
  }
  return list.reverse();
}

const current = (ranked: number, casualEvery = 5, lossEvery = 3, gain?: number) =>
  seasonMatches({ season: SEASON, ranked, casualEvery, lossEvery, ...(gain ? { gain } : {}) }, 1);
const previous = () =>
  seasonMatches({ season: PAST_SEASON, ranked: 24, casualEvery: 4, lossEvery: 3 }, 2);

/** Partida antiga (sem placar) e deck apagado entre as três mais recentes. */
function withEdges(matches: WorldMatch[]): WorldMatch[] {
  return matches.map((match, index) => {
    if (index === 1) return { ...match, opponent: null };
    if (index === 2) return { ...match, score: null, turns: null };
    if (index === 3) return { ...match, deckDeleted: true };
    return match;
  });
}

export const WORLDS = {
  full: (): World => ({ matches: [...withEdges(current(40)), ...previous()], position: 34 }),
  top: (): World => ({ matches: current(48, 9, 16, 14), position: 1 }),
  few: (): World => ({ matches: current(3, 0, 2), position: 4 }),
  casual: (): World => ({
    matches: current(6, 0, 3).map((match) => ({
      ...match,
      mode: "casual" as const,
      ratingDelta: null,
      before: null,
      after: null,
    })),
    position: 34,
  }),
  fresh: (): World => ({ matches: previous(), position: 58 }),
  never: (): World => ({ matches: [], position: 1 }),
} as const;

const totals = (matches: readonly WorldMatch[]) => {
  const wins = matches.filter((match) => match.result === "win").length;
  return { games: matches.length, wins, losses: matches.length - wins };
};

function standing(world: World, season: string) {
  const ranked = world.matches.filter((m) => m.mode === "ranked" && m.season === season);
  if (ranked.length === 0) return null;
  return {
    season,
    position: world.position,
    points: ranked[0]!.after!,
    peak: Math.max(1500, ...ranked.map((match) => match.after!)),
    ...totals(ranked),
    final: season !== SEASON,
  };
}

const filtered = (world: World, mode: string, season: string) =>
  world.matches.filter(
    (match) =>
      (mode === "all" || match.mode === mode) && (season === "all" || match.season === season),
  );

export function statsOf(world: World, mode: string, season: string): UserStats {
  const list = filtered(world, mode, season);
  const legends = [...new Set(list.map((match) => match.yourDeck.legend))]
    .map((legend) => {
      const mine = list.filter((match) => match.yourDeck.legend === legend);
      return { legend, ...totals(mine), lastDeckName: mine[0]!.yourDeck.name };
    })
    .sort((a, b) => b.games - a.games);
  let length = 0;
  while (length < list.length && list[length]!.result === list[0]!.result) length += 1;
  const last10 = list.slice(0, 10).map((match) => match.result);
  const past = filtered(world, mode, PAST_SEASON);
  const pastStanding = standing(world, PAST_SEASON);
  const [year, month] = SEASON.split("-").map(Number);
  return {
    season,
    ...(season === SEASON
      ? { seasonEndsAt: new Date(Date.UTC(year!, month!, 1) - 1).toISOString() }
      : {}),
    seasons: [...new Set([SEASON, ...world.matches.map((match) => match.season)])],
    totals: totals(list),
    streak: length === 0 ? null : { kind: list[0]!.result, length },
    last10,
    legends,
    ranked: standing(world, season === "all" ? SEASON : season),
    points:
      mode === "casual"
        ? []
        : world.matches
            .filter((m) => m.mode === "ranked" && (season === "all" || m.season === season))
            .map((match) => ({
              id: match.matchId,
              season: match.season,
              date: match.finishedAt,
              before: match.before!,
              after: match.after!,
              result: match.result,
              yourLegend: match.yourDeck.legend,
              opponentLegend: match.opponentDeck.legend,
              opponentName: match.opponent?.displayName ?? null,
            }))
            .reverse(),
    previous:
      season === SEASON && list.length === 0 && past.length > 0
        ? {
            season: PAST_SEASON,
            position: pastStanding?.position ?? null,
            points: pastStanding?.points ?? null,
            peak: pastStanding?.peak ?? null,
            totals: totals(past),
            last10: past.slice(0, 10).map((match) => match.result),
          }
        : null,
  };
}

function item({ before, after, deckDeleted, ...match }: WorldMatch): UserMatchItem {
  void before;
  void after;
  void deckDeleted;
  return match;
}

export function detailOf(match: WorldMatch): UserMatchDetail {
  const old = match.score === null;
  const points = match.before === null ? null : { before: match.before, after: match.after! };
  return {
    ...item(match),
    ratings:
      points === null || old
        ? null
        : { you: points, opponent: { before: 1600, after: 1600 - (match.ratingDelta ?? 0) } },
    details: old
      ? null
      : {
          firstPlayer: "opponent",
          battlefields: { you: "Zaun Warrens", opponent: "Ruined Monastery" },
          openingHand: ["Traveling Merchant", "Tideturner", "Rebuke", "Gust"],
          mulliganCount: 1,
          points,
          deckExists: !match.deckDeleted,
        },
  };
}

export interface YouApi {
  /** Caminho e query de cada pedido, na ordem de chegada. */
  readonly requests: string[];
  world: World;
  /** `"ok"` devolve o mundo; número devolve esse status. */
  stats: "ok" | number;
  matches: "ok" | number;
  detail: "ok" | number;
  /** Status da próxima página (`cursor`). */
  more: "ok" | number;
  /** Segura a resposta do tipo pedido até `release()`. */
  hold(kind: "stats" | "matches" | "detail" | "more"): () => void;
}

/** Intercepta `/api/me/*` e a arte das cartas. */
export async function mockYou(page: Page, world: World = WORLDS.full()): Promise<YouApi> {
  const gates = new Map<string, Promise<void>>();
  const api: YouApi = {
    requests: [],
    world,
    stats: "ok",
    matches: "ok",
    detail: "ok",
    more: "ok",
    hold(kind) {
      let release!: () => void;
      gates.set(kind, new Promise<void>((resolve) => (release = resolve)));
      return () => {
        gates.delete(kind);
        release();
      };
    },
  };
  await stubCardArt(page);
  const fail = (route: Route, status: number) =>
    json(route, { error: status === 404 ? "not_found" : "internal_error" }, status);

  await page.route("**/api/me/**", async (route) => {
    const url = new URL(route.request().url());
    api.requests.push(`${url.pathname}${url.search}`);
    const mode = url.searchParams.get("mode") ?? "all";
    const season = url.searchParams.get("season") ?? SEASON;
    if (url.pathname === "/api/me/stats") {
      await gates.get("stats");
      if (api.stats !== "ok") return fail(route, api.stats);
      return json(route, statsOf(api.world, mode, season));
    }
    if (url.pathname === "/api/me/matches") {
      const cursor = url.searchParams.get("cursor");
      await gates.get(cursor === null ? "matches" : "more");
      const status = cursor === null ? api.matches : api.more;
      if (status !== "ok") return fail(route, status);
      const legend = url.searchParams.get("legend");
      // O limite 1 sem temporada é a pergunta "qual foi a última partida?".
      const list = filtered(api.world, mode, url.searchParams.get("season") ?? "all").filter(
        (match) => legend === null || match.yourDeck.legend === legend,
      );
      const from = Number(cursor ?? 0);
      const limit = Number(url.searchParams.get("limit") ?? 20);
      return json(route, {
        items: list.slice(from, from + limit).map(item),
        nextCursor: from + limit < list.length ? String(from + limit) : null,
      });
    }
    await gates.get("detail");
    if (api.detail !== "ok") return fail(route, api.detail);
    const id = decodeURIComponent(url.pathname.split("/").at(-1)!);
    const match = api.world.matches.find((candidate) => candidate.matchId === id);
    if (match === undefined) return fail(route, 404);
    return json(route, detailOf(match));
  });
  return api;
}
