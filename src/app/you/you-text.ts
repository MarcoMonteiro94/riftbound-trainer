/**
 * Textos e números da tela `/you` (#1311). Puro: sem React, DOM ou relógio (o
 * "agora" entra como argumento). Datas saem no fuso de quem lê; a temporada é o
 * mês UTC e vem da API.
 */
import { seasonLabel } from "@/lib/leaderboard";
import { legendParts } from "../leaderboard/leaderboard-text";

export type MatchMode = "all" | "ranked" | "casual";

/** % de vitórias só a partir deste número de partidas. */
export { WIN_RATE_MIN_GAMES } from "../leaderboard/leaderboard-text";

/** Partidas por página ("Show 12 more"). */
export const PAGE_SIZE = 12;

const MINUS = "−";
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const formatNumber = (value: number): string => value.toLocaleString("en-US");

export function plural(count: number, noun: string): string {
  const many = noun.endsWith("ss") || noun.endsWith("ch") ? `${noun}es` : `${noun}s`;
  return `${formatNumber(count)} ${count === 1 ? noun : many}`;
}

export function winRateLabel(wins: number, games: number): string | null {
  return games < 10 ? null : `${Math.round((wins / games) * 100)}%`;
}

export function delta(points: number): { readonly text: string; readonly tone: "up" | "down" } {
  const sign = points > 0 ? "+" : points < 0 ? MINUS : "";
  return { text: `${sign}${formatNumber(Math.abs(points))}`, tone: points > 0 ? "up" : "down" };
}

export function streakLabel(
  streak: { readonly kind: "win" | "loss"; readonly length: number } | null,
): string | null {
  return streak === null ? null : plural(streak.length, streak.kind === "win" ? "win" : "loss");
}

const MODE_NOUN: Readonly<Record<MatchMode, string>> = {
  all: "",
  ranked: "Ranked ",
  casual: "Casual ",
};

export function countLabel(games: number, mode: MatchMode): string {
  if (games === 0) return mode === "all" ? "no matches yet" : `no ${MODE_NOUN[mode]}matches`;
  return `${formatNumber(games)} ${MODE_NOUN[mode]}${games === 1 ? "match" : "matches"}`;
}

export function seasonName(season: string): string {
  return season === "all" ? "All time" : seasonLabel(season);
}

export function seasonEndsLabel(endsAt: string, now: number): string {
  const left = Date.parse(endsAt) - now;
  if (!(left >= MINUTE)) return "season ending now";
  const days = Math.floor(left / DAY);
  const hours = Math.floor((left % DAY) / HOUR);
  const minutes = Math.floor((left % HOUR) / MINUTE);
  if (days > 0) return `season ends in ${days}d ${hours}h`;
  return hours > 0 ? `season ends in ${hours}h ${minutes}m` : `season ends in ${minutes}m`;
}

/** 0 = hoje, 1 = ontem, comparando dias do calendário local. */
function daysAgo(date: Date, now: number): number {
  const start = (value: Date) =>
    new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  return Math.round((start(new Date(now)) - start(date)) / DAY);
}

export function dayLabel(iso: string, now: number): string {
  const date = new Date(iso);
  const ago = daysAgo(date, now);
  if (ago === 0) return "Today";
  if (ago === 1) return "Yesterday";
  const year = date.getFullYear() === new Date(now).getFullYear() ? undefined : "numeric";
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year });
}

export function timeLabel(iso: string): string {
  const date = new Date(iso);
  return `${date.getHours()}:${String(date.getMinutes()).padStart(2, "0")}`;
}

/** "12:27", ou "Yesterday, 12:27" quando os números são de outro dia. */
export function sinceLabel(loadedAt: number, now: number): string {
  const iso = new Date(loadedAt).toISOString();
  const day = dayLabel(iso, now);
  return day === "Today" ? timeLabel(iso) : `${day}, ${timeLabel(iso)}`;
}

export function durationLabel(durationMs: number): string {
  return durationMs < MINUTE ? "<1 min" : `${Math.round(durationMs / MINUTE)} min`;
}

export function matchLength(turns: number | null, durationMs: number): string {
  const length = durationLabel(durationMs);
  return turns === null ? length : `${plural(turns, "turn")}, ${length}`;
}

export function scoreLabel(
  score: { readonly you: number; readonly opponent: number } | null,
): string | null {
  return score === null ? null : `${score.you}–${score.opponent}`;
}

/**
 * Como a partida acabou. Sem placar salvo não há número: a Victory Score muda
 * com alguns battlefields.
 */
export function endedLabel(
  reason: "concede" | "victory",
  result: "win" | "loss",
  score: { readonly you: number; readonly opponent: number } | null,
): string {
  if (reason === "concede") return result === "win" ? "They conceded" : "You conceded";
  const who = result === "win" ? "You" : "They";
  if (score === null) return `${who} reached the Victory Score`;
  return `${who} reached ${result === "win" ? score.you : score.opponent} points`;
}

/** Nome curto de cada Legend; com o epíteto quando duas dividem o nome. */
export function legendNames(names: readonly string[]): Map<string, string> {
  const shared = new Map<string, number>();
  for (const name of new Set(names)) {
    const short = legendParts(name).name;
    shared.set(short, (shared.get(short) ?? 0) + 1);
  }
  return new Map(
    names.map((name) => {
      const { name: short, epithet } = legendParts(name);
      return [name, (shared.get(short) ?? 0) > 1 ? `${short}, ${epithet}` : short];
    }),
  );
}

export function emptyMatchesText({
  legend,
  mode,
  season,
}: {
  readonly legend: string | null;
  readonly mode: MatchMode;
  readonly season: string;
}): string {
  const who = legend === null ? "" : `${legend} `;
  return `No ${who}${MODE_NOUN[mode]}matches in ${seasonName(season)}.`;
}
