/**
 * Textos e números da tela de Leaderboard (#1300). Puro: sem React, DOM ou
 * relógio (o "agora" entra como argumento); horas de partida saem no fuso de
 * quem lê, temporada é o mês UTC.
 */
import { seasonLabel, type LeaderboardEntry } from "@/lib/leaderboard";
import { cardSlug } from "@/lib/sim/cards/card-detail";
import { rankFor, type RankTierId } from "@/lib/sim/online/ranks";

/** % de vitórias só a partir deste número de partidas. */
export const WIN_RATE_MIN_GAMES = 10;

export const formatNumber = (value: number): string => value.toLocaleString("en-US");

export function winRate(wins: number, games: number): string | null {
  return games < WIN_RATE_MIN_GAMES ? null : `${((wins / games) * 100).toFixed(1)}%`;
}

/** "December" a partir de "2026-12". */
export function monthName(season: string): string {
  return seasonLabel(season).split(" ")[0] ?? season;
}

/** Mês em que os pontos voltaram ao início: o seguinte ao da temporada. */
export function monthAfter(season: string): string {
  const month = Number(season.slice(5));
  return monthName(`${season.slice(0, 4)}-${String((month % 12) + 1).padStart(2, "0")}`);
}

/** A temporada com partidas mais recente antes da atual, ou null. */
export function previousSeason(seasons: readonly string[], current: string): string | null {
  return (
    seasons
      .filter((season) => season < current)
      .sort()
      .at(-1) ?? null
  );
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export function endsInLabel(season: string, now: number): string {
  const year = Number(season.slice(0, 4));
  // `month` 1..12 como índice de Date.UTC já é o mês seguinte.
  const left = Date.UTC(year, Number(season.slice(5)), 1) - now;
  if (left < MINUTE) return "ending now";
  const days = Math.floor(left / DAY);
  const hours = Math.floor((left % DAY) / HOUR);
  const minutes = Math.floor((left % HOUR) / MINUTE);
  if (days > 0) return `ends in ${days}d ${hours}h`;
  return hours > 0 ? `ends in ${hours}h ${minutes}m` : `ends in ${minutes}m`;
}

const clock = (date: Date) =>
  date.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const shortDay = (date: Date) =>
  date.toLocaleDateString("en-US", { month: "short", day: "numeric" });

/** 0 = hoje, 1 = ontem, comparando dias do calendário local. */
function daysAgo(date: Date, now: number): number {
  const startOfDay = (value: Date) =>
    new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  return Math.round((startOfDay(new Date(now)) - startOfDay(date)) / DAY);
}

export function lastMatchLabel(
  iso: string | null,
  { now, past }: { readonly now: number; readonly past: boolean },
): string | null {
  if (iso === null) return null;
  const date = new Date(iso);
  if (past) return shortDay(date);
  const ago = daysAgo(date, now);
  const day = ago === 0 ? "Today" : ago === 1 ? "Yesterday" : shortDay(date);
  return `${day}, ${clock(date)}`;
}

/** "today at 10:31" no aviso de sem internet. */
export function loadedAtLabel(loadedAt: number, now: number): string {
  const date = new Date(loadedAt);
  return `${daysAgo(date, now) === 0 ? "today" : shortDay(date)} at ${clock(date)}`;
}

export interface NextUp {
  readonly kind: "behind" | "tied" | "lead";
  readonly points: number;
  readonly player: LeaderboardEntry;
}

/** Quem você precisa passar; em primeiro, quem vem logo atrás. */
export function nextUp(
  entries: readonly LeaderboardEntry[],
  me: LeaderboardEntry,
  ahead: LeaderboardEntry | null,
): NextUp | null {
  if (ahead !== null) {
    const points = ahead.rating - me.rating;
    return { kind: points === 0 ? "tied" : "behind", points, player: ahead };
  }
  const second = entries[1];
  return second === undefined
    ? null
    : { kind: "lead", points: me.rating - second.rating, player: second };
}

export interface RankBar {
  readonly tier: RankTierId;
  readonly name: string;
  /** Piso da faixa atual. */
  readonly floor: number;
  /** Largura da barra, 3..100. */
  readonly percent: number;
  readonly next: { readonly name: string; readonly points: number } | null;
  /** Texto alternativo da barra. */
  readonly label: string;
}

export const pointsWord = (points: number) => (points === 1 ? "point" : "points");

export function rankBar(rating: number): RankBar {
  const rank = rankFor(rating);
  const next =
    rank.next === null || rank.pointsToNext === null
      ? null
      : { name: rank.next.name, points: rank.pointsToNext };
  return {
    tier: rank.tier.id,
    name: rank.tier.name,
    floor: rank.tier.min,
    percent: next === null ? 100 : Math.max(3, Math.round(rank.progress * 100)),
    next,
    label: next === null ? "Top rank" : `${next.points} ${pointsWord(next.points)} to ${next.name}`,
  };
}

export interface LegendOption {
  readonly slug: string;
  readonly label: string;
}

/** "Irelia - Blade Dancer" → nome curto e epíteto. */
export function legendParts(name: string): { readonly name: string; readonly epithet: string } {
  const [short, ...rest] = name.split(" - ");
  return { name: short ?? name, epithet: rest.join(" - ") };
}

/**
 * Legends presentes na tabela, por nome curto. A Legend do link entra mesmo sem
 * ninguém jogando (se for uma Legend conhecida), para o filtro mostrar o que filtrou.
 */
export function legendOptions(
  entries: readonly LeaderboardEntry[],
  selected: string,
  catalogLegends: readonly string[] = [],
): LegendOption[] {
  const names = new Map<string, string>();
  for (const { legend } of entries) if (legend !== null) names.set(cardSlug(legend), legend);
  const linked = catalogLegends.find((name) => cardSlug(name) === selected);
  if (linked !== undefined) names.set(selected, linked);
  const shared = new Map<string, number>();
  for (const name of names.values()) {
    const short = legendParts(name).name;
    shared.set(short, (shared.get(short) ?? 0) + 1);
  }
  return [...names]
    .map(([slug, name]) => {
      const { name: short, epithet } = legendParts(name);
      return { slug, label: (shared.get(short) ?? 0) > 1 ? `${short}, ${epithet}` : short };
    })
    .sort((a, b) => a.label.localeCompare(b.label, "en-US"));
}
