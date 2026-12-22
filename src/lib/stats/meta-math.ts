/**
 * Matemática pura da tela de estatísticas do meta (#1290): percentual,
 * margem de 95%, grupos (Favored / Even / Unfavored / Not enough games yet),
 * win rate ajustado, taxa de uso e cor da célula. Puro: sem React, DB, relógio,
 * rede ou DOM. As fórmulas vêm do protótipo aprovado (`ci`, `rows`, `tone`,
 * `heat` em `stats.js`) e só leem contagens cruas de `meta-contract.ts`.
 */
import type { MetaCell, MetaLegend, MetaMirror, MetaRecord } from "./meta-contract";
import { compareText } from "./order";

/** Percentual só aparece a partir de 20 partidas (regra da tela). */
export const META_MIN_GAMES = 20;
export const META_MARGIN_Z = 1.96;
/** Piso de variância do protótipo: `max(.02, p * (1 - p))`. */
export const META_VARIANCE_FLOOR = 0.02;
/** Delta de 50% em que a célula já satura a cor de calor. */
export const META_HEAT_RANGE = 0.22;
/** Perto de 50% a célula fica neutra. */
export const META_HEAT_NEUTRAL = 0.015;

export const META_GROUPS = ["fav", "even", "unf", "few"] as const;
export type MetaGroup = (typeof META_GROUPS)[number];

export const META_GROUP_LABELS: Readonly<Record<MetaGroup, string>> = {
  fav: "Favored",
  even: "Even",
  unf: "Unfavored",
  few: "Not enough games yet",
};

export const META_GROUP_DESCRIPTIONS: Readonly<Record<MetaGroup, string>> = {
  fav: "The whole margin of error sits above 50%.",
  even: "The margin still crosses 50%. This means “can’t tell yet”, not “average”. It empties out as more matches are played.",
  unf: "The whole margin of error sits below 50%.",
  few: "Win rate shows from 20 games. Until then we only count the games.",
};

export type MetaTone = "up" | "down" | "neutral" | "muted";
export type MetaHeatDirection = "up" | "down" | "neutral";

export interface MetaHeat {
  readonly direction: MetaHeatDirection;
  /** 0..1: quanto a cor se afasta da superfície neutra. */
  readonly strength: number;
  /** Percentagem de `color-mix` (10..44) quando não é neutra. */
  readonly mixPercent: number;
}

function assertCount(value: number, name: string): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new RangeError(`${name} must be a non-negative integer`);
  }
}

function assertRecord(wins: number, games: number): void {
  assertCount(games, "games");
  assertCount(wins, "wins");
  if (wins > games) throw new RangeError("wins must be between 0 and games");
}

/** Fração [0, 1]; `null` sem jogos. Valida contagens e `wins <= games`. */
export function metaRatio(wins: number, games: number): number | null {
  assertRecord(wins, games);
  return games === 0 ? null : wins / games;
}

/** `true` a partir de 20 partidas, quando o percentual pode aparecer. */
export function hasMetaSample(games: number): boolean {
  assertCount(games, "games");
  return games >= META_MIN_GAMES;
}

/**
 * Margem de erro de 95% usada na tela: `1.96 * sqrt(max(.02, p(1-p)) / n)`.
 * Sem jogos devolve 0 (não há o que mostrar).
 */
export function marginOfError(wins: number, games: number): number {
  assertRecord(wins, games);
  if (games === 0) return 0;
  const p = wins / games;
  const variance = Math.max(META_VARIANCE_FLOOR, p * (1 - p));
  return META_MARGIN_Z * Math.sqrt(variance / games);
}

/**
 * Grupo da Legend (ou do confronto) pela margem de 95%: abaixo de 20 jogos é
 * "few"; margem inteira acima de 50% é "fav"; inteira abaixo é "unf"; o resto
 * é "even".
 */
export function metaGroup(wins: number, games: number): MetaGroup {
  assertRecord(wins, games);
  if (games < META_MIN_GAMES) return "few";
  const p = wins / games;
  const m = marginOfError(wins, games);
  if (p - m > 0.5) return "fav";
  if (p + m < 0.5) return "unf";
  return "even";
}

/** Tom do número (cor de vitória/derrota/neutro) com a mesma regra dos grupos. */
export function tone(wins: number, games: number): MetaTone {
  const group = metaGroup(wins, games);
  if (group === "few") return "muted";
  if (group === "fav") return "up";
  if (group === "unf") return "down";
  return "neutral";
}

/** Cor de calor da célula: `|p - 0.5|` mapeado de 10% a 44% de mix. */
export function cellHeat(wins: number, games: number): MetaHeat {
  assertRecord(wins, games);
  if (games === 0) return { direction: "neutral", strength: 0, mixPercent: 0 };
  const delta = wins / games - 0.5;
  if (Math.abs(delta) < META_HEAT_NEUTRAL) {
    return { direction: "neutral", strength: 0, mixPercent: 0 };
  }
  const strength = Math.min(1, Math.abs(delta) / META_HEAT_RANGE);
  return {
    direction: delta > 0 ? "up" : "down",
    strength,
    mixPercent: Math.round(10 + strength * 34),
  };
}

/** CSS da célula (tokens apenas), equivalente ao `heat` do protótipo. */
export function cellHeatBackground(wins: number, games: number): string {
  const heat = cellHeat(wins, games);
  if (heat.direction === "neutral") return "var(--color-surface-2)";
  const token = heat.direction === "up" ? "--color-success" : "--color-danger";
  return `color-mix(in srgb, var(${token}) ${heat.mixPercent}%, var(--color-surface))`;
}

/** Fração [0, 1] → "60.0%" (ou "–" sem valor). */
export function formatPercent(value: number | null, digits = 1): string {
  if (value === null) return "–";
  if (!Number.isFinite(value) || value < 0 || value > 1) {
    throw new RangeError("percent value must be between 0 and 1");
  }
  return `${(value * 100).toFixed(digits)}%`;
}

/** Margem em pontos percentuais: "±10.0". */
export function formatMargin(margin: number): string {
  if (!Number.isFinite(margin) || margin < 0) {
    throw new RangeError("margin must be a non-negative finite number");
  }
  return `±${(margin * 100).toFixed(1)}`;
}

/** Posição (0..100) do marcador/faixa no eixo da barra de intervalo. */
export function intervalPosition(value: number): number {
  if (!Number.isFinite(value)) throw new RangeError("value must be finite");
  return Math.max(2, Math.min(98, 50 + (value - 0.5) * 250));
}

export interface MetaTierRow {
  readonly legend: string;
  readonly source: MetaLegend;
  readonly games: number;
  readonly wins: number;
  readonly mirrors: number;
  readonly players: number;
  readonly first: MetaRecord;
  readonly second: MetaRecord;
  readonly medianTurns: number | null;
  /** Win rate exibível: `null` abaixo de 20 partidas (ou sem partidas). */
  readonly winRate: number | null;
  /** Fração bruta (0 quando não há partidas), para ordenação/ajuste. */
  readonly rawWinRate: number;
  readonly margin: number;
  readonly group: MetaGroup;
  readonly tone: MetaTone;
  /** Win rate ajustado pelo uso dos oponentes; `null` quando não há oponentes. */
  readonly adjusted: number | null;
  readonly playRate: number;
  /** Fração dos assentos (0..1) que enfrentam esta Legend. */
  readonly orderTracked: boolean;
}

/**
 * Linhas da Tier list a partir de `legends` + `cells`. O ajustado pondera cada
 * confronto pelo uso do oponente e suaviza com 12 partidas no win rate da
 * própria linha: `(w + wr*12) / (g + 12)`.
 */
export function tierRows(
  legends: readonly MetaLegend[],
  cells: readonly MetaCell[],
): readonly MetaTierRow[] {
  const byPair = new Map<string, MetaCell>();
  for (const cell of cells) byPair.set(`${cell.legend}\u0000${cell.opponent}`, cell);

  const seats = legends.reduce((total, legend) => total + legend.games + 2 * legend.mirrors, 0);
  const base = legends.map((legend) => {
    const raw = legend.games === 0 ? 0 : legend.wins / legend.games;
    return {
      legend: legend.legend,
      source: legend,
      games: legend.games,
      wins: legend.wins,
      mirrors: legend.mirrors,
      players: legend.players,
      first: legend.first,
      second: legend.second,
      medianTurns: legend.medianTurns,
      winRate: legend.games >= META_MIN_GAMES ? raw : null,
      rawWinRate: raw,
      margin: marginOfError(legend.wins, legend.games),
      group: metaGroup(legend.wins, legend.games),
      tone: tone(legend.wins, legend.games),
      adjusted: null as number | null,
      playRate: seats === 0 ? 0 : (legend.games + 2 * legend.mirrors) / seats,
      orderTracked: legend.first.games + legend.second.games > 0,
    };
  });

  const adjusted = base.map((row) => {
    let sum = 0;
    let weight = 0;
    for (const opponent of base) {
      if (opponent.legend === row.legend || opponent.playRate <= 0) continue;
      const cell = byPair.get(`${row.legend}\u0000${opponent.legend}`);
      const games = cell?.games ?? 0;
      const wins = cell?.wins ?? 0;
      sum += opponent.playRate * ((wins + row.rawWinRate * 12) / (games + 12));
      weight += opponent.playRate;
    }
    return weight === 0 ? null : sum / weight;
  });

  return base
    .map((row, index) => ({ ...row, adjusted: adjusted[index] ?? null }))
    .filter((row) => row.games + row.mirrors > 0);
}

export const META_TIER_SORT_KEYS = [
  "games",
  "players",
  "wr",
  "first",
  "second",
  "adj",
  "use",
] as const;
export type MetaTierSortKey = (typeof META_TIER_SORT_KEYS)[number];

function sortValue(row: MetaTierRow, key: MetaTierSortKey): number {
  switch (key) {
    case "games":
      return row.games;
    case "players":
      return row.players;
    case "wr":
      return row.rawWinRate;
    case "first":
      return row.first.games === 0 ? 0 : row.first.wins / row.first.games;
    case "second":
      return row.second.games === 0 ? 0 : row.second.wins / row.second.games;
    case "adj":
      return row.adjusted ?? -1;
    case "use":
      return row.playRate;
  }
}

/** Ordena a Tier list pelo cabeçalho escolhido (sempre decrescente). */
export function sortTierRows(
  rows: readonly MetaTierRow[],
  key: MetaTierSortKey,
): readonly MetaTierRow[] {
  return [...rows].sort((a, b) => {
    const delta = sortValue(b, key) - sortValue(a, key);
    if (delta !== 0) return delta;
    return compareText(a.legend, b.legend);
  });
}

export interface MetaTierGroup {
  readonly group: MetaGroup;
  readonly rows: readonly MetaTierRow[];
}

/** Agrupa na ordem fixa Favored, Even, Unfavored, Not enough games yet; omite vazios. */
export function groupTierRows(rows: readonly MetaTierRow[]): readonly MetaTierGroup[] {
  const groups: MetaTierGroup[] = [];
  for (const group of META_GROUPS) {
    const inGroup = rows.filter((row) => row.group === group);
    if (inGroup.length > 0) groups.push({ group, rows: inGroup });
  }
  return groups;
}

export interface MetaMatchupRow {
  readonly legend: string;
  readonly opponent: string;
  readonly games: number;
  readonly wins: number;
  readonly first: MetaRecord;
  readonly second: MetaRecord;
  readonly medianTurns: number | null;
  readonly winRate: number | null;
  readonly rawWinRate: number;
  readonly margin: number;
  readonly group: MetaGroup;
  readonly tone: MetaTone;
  readonly orderTracked: boolean;
}

/** Confrontos de uma Legend contra as outras (exclui espelho e zero jogos). */
export function matchupRows(legend: string, cells: readonly MetaCell[]): readonly MetaMatchupRow[] {
  return cells
    .filter((cell) => cell.legend === legend && cell.opponent !== legend && cell.games > 0)
    .map((cell) => {
      const raw = cell.games === 0 ? 0 : cell.wins / cell.games;
      return {
        legend: cell.legend,
        opponent: cell.opponent,
        games: cell.games,
        wins: cell.wins,
        first: cell.first,
        second: cell.second,
        medianTurns: cell.medianTurns,
        winRate: cell.games >= META_MIN_GAMES ? raw : null,
        rawWinRate: raw,
        margin: marginOfError(cell.wins, cell.games),
        group: metaGroup(cell.wins, cell.games),
        tone: tone(cell.wins, cell.games),
        orderTracked: cell.first.games + cell.second.games > 0,
      };
    })
    .sort((a, b) => b.games - a.games || compareText(a.opponent, b.opponent));
}

/** As Legends mais jogadas (top da grade de Matchups). */
export function topLegends(rows: readonly MetaTierRow[], limit = 12): readonly MetaTierRow[] {
  if (!Number.isInteger(limit) || limit < 0) throw new RangeError("limit must be >= 0");
  return [...rows]
    .sort((a, b) => b.games - a.games || b.wins - a.wins || compareText(a.legend, b.legend))
    .slice(0, limit);
}

/** A Legend mais jogada (fallback de link inválido e padrão de By Legend). */
export function mostPlayedLegend(rows: readonly MetaTierRow[]): MetaTierRow | null {
  return topLegends(rows, 1)[0] ?? null;
}

/** Taxa de vitória de quem joga primeiro no espelho; `null` abaixo de 20 ou sem ordem. */
export function mirrorFirstWinRate(mirror: MetaMirror): number | null {
  if (mirror.matches < META_MIN_GAMES) return null;
  if (mirror.first.games < META_MIN_GAMES) return null;
  return mirror.first.wins / mirror.first.games;
}

/** Taxa de vitória de quem joga segundo no espelho (complemento da de 1º). */
export function mirrorSecondWinRate(mirror: MetaMirror): number | null {
  const first = mirrorFirstWinRate(mirror);
  return first === null ? null : 1 - first;
}

/** Procura uma célula pelo par (legend contra opponent). */
export function findCell(
  cells: readonly MetaCell[],
  legend: string,
  opponent: string,
): MetaCell | undefined {
  return cells.find((cell) => cell.legend === legend && cell.opponent === opponent);
}

/** Procura o espelho de uma Legend. */
export function findMirror(mirrors: readonly MetaMirror[], legend: string): MetaMirror | undefined {
  return mirrors.find((mirror) => mirror.legend === legend);
}
