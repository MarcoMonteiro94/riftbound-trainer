/**
 * Faixas de rank do Ranked (#1177/#1178): função pura de pontos → tier
 * (Rookie < 1300, faixas de 100, Silver em 1500, Master >= 2000) e progresso
 * até o próximo rank. Não guarda rank: ele é sempre derivado dos pontos.
 * O rank é só um rótulo: a mecânica continua Elo sobre os pontos.
 */

export const RANK_TIER_IDS = [
  "rookie",
  "iron",
  "bronze",
  "silver",
  "gold",
  "platinum",
  "emerald",
  "diamond",
  "master",
] as const;

export type RankTierId = (typeof RANK_TIER_IDS)[number];

export interface RankTier {
  readonly id: RankTierId;
  readonly name: string;
  /** Inclusive lower bound of the band. */
  readonly min: number;
  /** Inclusive lower bound of the next band; null at the top rank. */
  readonly nextAt: number | null;
}

export const RANK_TIERS: readonly RankTier[] = [
  { id: "rookie", name: "Rookie", min: 0, nextAt: 1300 },
  { id: "iron", name: "Iron", min: 1300, nextAt: 1400 },
  { id: "bronze", name: "Bronze", min: 1400, nextAt: 1500 },
  { id: "silver", name: "Silver", min: 1500, nextAt: 1600 },
  { id: "gold", name: "Gold", min: 1600, nextAt: 1700 },
  { id: "platinum", name: "Platinum", min: 1700, nextAt: 1800 },
  { id: "emerald", name: "Emerald", min: 1800, nextAt: 1900 },
  { id: "diamond", name: "Diamond", min: 1900, nextAt: 2000 },
  { id: "master", name: "Master", min: 2000, nextAt: null },
];

const BAND_WIDTH = 100;

export interface RankPosition {
  readonly tier: RankTier;
  readonly tierIndex: number;
  readonly next: RankTier | null;
  /** 0..1 within the current band (Master is always 1). */
  readonly progress: number;
  /** Points still needed for the next tier, or null at the top. */
  readonly pointsToNext: number | null;
}

export interface RankChange {
  readonly from: RankPosition;
  readonly to: RankPosition;
  readonly delta: number;
  readonly direction: "promoted" | "demoted" | "unchanged";
}

function normalizePoints(rating: number): number {
  if (!Number.isFinite(rating)) return 0;
  return Math.max(0, Math.floor(rating));
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

export function rankFor(rating: number): RankPosition {
  const points = normalizePoints(rating);
  let tierIndex = 0;
  for (let index = 0; index < RANK_TIERS.length; index += 1) {
    if (points >= RANK_TIERS[index]!.min) tierIndex = index;
    else break;
  }
  const tier = RANK_TIERS[tierIndex]!;
  const next = tier.nextAt === null ? null : (RANK_TIERS[tierIndex + 1] ?? null);
  if (next === null || tier.nextAt === null) {
    return { tier, tierIndex, next: null, progress: 1, pointsToNext: null };
  }
  // Rookie não tem piso próprio: a barra cobre a faixa de 100 que termina em Iron.
  const bandStart = tier.id === "rookie" ? tier.nextAt - BAND_WIDTH : tier.min;
  const span = Math.max(1, tier.nextAt - bandStart);
  return {
    tier,
    tierIndex,
    next,
    progress: clamp01((points - bandStart) / span),
    pointsToNext: Math.max(0, tier.nextAt - points),
  };
}

export function rankChange(before: number, after: number): RankChange {
  const from = rankFor(before);
  const to = rankFor(after);
  const direction =
    to.tierIndex > from.tierIndex
      ? "promoted"
      : to.tierIndex < from.tierIndex
        ? "demoted"
        : "unchanged";
  return { from, to, delta: normalizePoints(after) - normalizePoints(before), direction };
}
