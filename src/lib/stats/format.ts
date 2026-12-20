/**
 * Formatação determinística em inglês para estatísticas (#1044/S3).
 * Datas e períodos são sempre UTC; nenhuma função lê o relógio.
 */
import type { StatsPeriod } from "./period";
import {
  statsPeriodSchema,
  statsSeasonSchema,
  STATS_PERIOD_ERROR,
  STATS_SEASON_ERROR,
} from "./period";
import type { Streak, WinLossTotals } from "./totals";
import { winRate } from "./totals";

export const EMPTY_VALUE = "—";
const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

function assertFiniteTimestamp(timestampMs: number): void {
  if (!Number.isFinite(timestampMs)) throw new RangeError("timestamp must be finite");
}

/** ISO 8601 UTC completo (`2026-12-20T14:05:00.000Z`). */
export function isoUtc(timestampMs: number): string {
  assertFiniteTimestamp(timestampMs);
  return new Date(timestampMs).toISOString();
}

/** Data UTC curta e determinística (`2026-12-20`). */
export function formatUtcDate(timestampMs: number): string {
  return isoUtc(timestampMs).slice(0, 10);
}

/** Data e hora UTC em minutos (`2026-12-20 14:05 UTC`). */
export function formatUtcDateTime(timestampMs: number): string {
  const iso = isoUtc(timestampMs);
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
}

/** Fração [0, 1] → porcentagem inteira ("60%"); `null` → "—". */
export function formatWinRate(rate: number | null): string {
  if (rate === null) return EMPTY_VALUE;
  if (!Number.isFinite(rate) || rate < 0 || rate > 1) {
    throw new RangeError("winRate must be between 0 and 1");
  }
  return `${Math.round(rate * 100)}%`;
}

/**
 * W-L com a taxa: `12–8 · 60%` (en dash e middle dot). Sem jogos devolve
 * `"—"` (o CTA/estado vazio fica a cargo da UI).
 */
export function formatRecord(totals: WinLossTotals): string {
  if (!Number.isInteger(totals.losses) || totals.losses < 0) {
    throw new RangeError("losses must be a non-negative integer");
  }
  const rate = winRate(totals.wins, totals.games);
  if (totals.wins + totals.losses !== totals.games) {
    throw new RangeError("games must equal wins + losses");
  }
  if (totals.games === 0) return EMPTY_VALUE;
  return `${totals.wins}–${totals.losses} · ${formatWinRate(rate)}`;
}

/** `"3-win streak"` / `"2-loss streak"`; sem streak devolve `null` (não mostrar). */
export function formatStreak(streak: Streak | null): string | null {
  if (streak === null) return null;
  if (streak.kind !== "win" && streak.kind !== "loss") {
    throw new RangeError('streak.kind must be "win" or "loss"');
  }
  if (!Number.isInteger(streak.length) || streak.length < 1) {
    throw new RangeError("streak.length must be a positive integer");
  }
  return `${streak.length}-${streak.kind} streak`;
}

/** Duração compacta: `42s`, `4m 05s`, `1h 01m`. */
export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) {
    throw new RangeError("duration must be a non-negative finite number");
  }
  const totalSeconds = Math.floor(ms / 1000);
  const seconds = totalSeconds % 60;
  const totalMinutes = Math.floor(totalSeconds / 60);
  const minutes = totalMinutes % 60;
  const hours = Math.floor(totalMinutes / 60);
  if (hours > 0) return `${hours}h ${String(minutes).padStart(2, "0")}m`;
  if (totalMinutes > 0) return `${totalMinutes}m ${String(seconds).padStart(2, "0")}s`;
  return `${seconds}s`;
}

/** Rótulo de período sempre com indicação UTC. */
export function formatPeriodLabel(period: StatsPeriod, season?: string | null): string {
  const parsedPeriod = statsPeriodSchema.safeParse(period);
  if (!parsedPeriod.success) throw new RangeError(STATS_PERIOD_ERROR);
  if (period === "7d") return "Last 7 days (UTC)";
  if (period === "30d") return "Last 30 days (UTC)";
  if (period === "all") return "All time (UTC)";
  const parsedSeason = statsSeasonSchema.safeParse(season ?? "");
  if (!parsedSeason.success) throw new RangeError(STATS_SEASON_ERROR);
  const [yearText, monthText] = parsedSeason.data.split("-");
  const month = Number(monthText);
  return `${MONTH_NAMES[month - 1]} ${yearText} (UTC)`;
}
