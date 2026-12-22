/**
 * Geometria da linha de pontos Ranked de `/you` (#1311). Puro: sem React, DOM
 * ou relógio. O tamanho e o modo "empilhado" (celular) entram de fora: quem os
 * escolhe é o CSS. Uma linha por temporada, cada uma partindo de 1500.
 */
import { RANK_TIERS, rankFor, type RankTierId } from "@/lib/sim/online/ranks";
import type { UserSeasonPoint } from "./you-data";
import { formatNumber, plural } from "./you-text";

export interface ChartInput {
  /** Partidas Ranked em ordem de data. */
  readonly points: readonly UserSeasonPoint[];
  readonly width: number;
  readonly height: number;
  /** Nome do rank embaixo do número, à esquerda (gráfico estreito). */
  readonly stacked: boolean;
  readonly now: number;
}

export interface ChartNode {
  readonly x: number;
  readonly y: number;
  readonly rating: number;
  readonly season: string;
  /** `null` no ponto de partida da temporada. */
  readonly match: UserSeasonPoint | null;
}

export interface ChartGridline {
  readonly y: number;
  readonly value: string;
  readonly valueX: number;
  readonly name: string;
  readonly nameX: number;
  readonly nameY: number;
}

export interface ChartLayout {
  readonly width: number;
  readonly height: number;
  readonly stacked: boolean;
  readonly plot: {
    readonly left: number;
    readonly right: number;
    readonly top: number;
    readonly bottom: number;
  };
  readonly nodes: readonly ChartNode[];
  readonly paths: readonly string[];
  readonly gridlines: readonly ChartGridline[];
  /** x das linhas verticais entre temporadas. */
  readonly dividers: readonly number[];
  readonly labels: readonly { readonly x: number; readonly text: string }[];
  /** Paradas do gradiente, na escala do topo (0) à base (100) da área. */
  readonly stops: readonly { readonly offset: number; readonly tier: RankTierId }[];
  readonly end: { readonly x: number; readonly y: number; readonly tier: RankTierId };
  readonly summary: string;
}

const START = 1500;
const TOP = 16;
const BOTTOM = 26;
const PADDING = 14;

const dayText = (date: Date) =>
  date.toLocaleDateString("en-US", { month: "short", day: "numeric" });

export function layoutChart({ points, width, height, stacked, now }: ChartInput): ChartLayout {
  const left = stacked ? 66 : 62;
  const right = width - (stacked ? 14 : 88);
  const bottom = height - BOTTOM;
  const seasons = [...new Set(points.map((point) => point.season))].sort();
  const raw = seasons.flatMap((season) => [
    { rating: START, season, match: null as UserSeasonPoint | null },
    ...points
      .filter((point) => point.season === season)
      .map((point) => ({ rating: point.after, season, match: point as UserSeasonPoint | null })),
  ]);
  const ratings = raw.map((node) => node.rating);
  const last = ratings.at(-1) ?? START;
  const lo = Math.min(START, ...ratings) - PADDING;
  const hi = Math.max(START, ...ratings, rankFor(last).next?.min ?? 0) + PADDING;
  const x = (index: number) =>
    raw.length < 2 ? right : left + (right - left) * (index / (raw.length - 1));
  const y = (rating: number) => TOP + (bottom - TOP) * (1 - (rating - lo) / (hi - lo));
  const nodes: ChartNode[] = raw.map((node, index) => ({
    ...node,
    x: x(index),
    y: y(node.rating),
  }));

  // Ranks do topo para a base; um limite muito perto do anterior fica de fora.
  const tiers = [...RANK_TIERS].reverse();
  const gap = stacked ? 32 : 22;
  // O nome empilhado desce 17px: perto demais da base ele tocaria as datas.
  const floor = bottom - (stacked ? 12 : 0);
  const gridlines: ChartGridline[] = [];
  for (const tier of tiers) {
    if (tier.min <= lo || tier.min >= hi) continue;
    const at = y(tier.min);
    const above = gridlines.at(-1);
    if (at > floor || (above !== undefined && at - above.y < gap)) continue;
    gridlines.push({
      y: at,
      value: formatNumber(tier.min),
      valueX: left - 8,
      name: tier.name,
      nameX: stacked ? left - 8 : right + 12,
      nameY: at + (stacked ? 17 : 4),
    });
  }

  const offset = (rating: number) => ((y(rating) - TOP) / (bottom - TOP)) * 100;
  const stops = tiers.flatMap((tier, index) => {
    const top = index === 0 ? Number.MAX_SAFE_INTEGER : tiers[index - 1]!.min;
    if (top <= lo || tier.min >= hi) return [];
    return [
      { offset: offset(Math.min(top, hi)), tier: tier.id },
      { offset: offset(Math.max(tier.min, lo)), tier: tier.id },
    ];
  });

  const paths = seasons.map((season) =>
    nodes
      .filter((node) => node.season === season)
      .map((node, index) => `${index === 0 ? "M" : "L"}${node.x.toFixed(1)} ${node.y.toFixed(1)}`)
      .join(""),
  );
  const dividers = seasons.slice(1).map((season) => {
    const first = nodes.findIndex((node) => node.season === season);
    return (nodes[first - 1]!.x + nodes[first]!.x) / 2;
  });

  return {
    width,
    height,
    stacked,
    plot: { left, right, top: TOP, bottom },
    nodes,
    paths,
    gridlines,
    dividers,
    labels: dateLabels(nodes, { stacked, now }),
    stops,
    end: { x: nodes.at(-1)?.x ?? right, y: y(last), tier: rankFor(last).tier.id },
    summary: `Ranked points from ${formatNumber(raw[0]?.rating ?? START)} to ${formatNumber(last)} over ${plural(points.length, "match")}. The matches below list every change.`,
  };
}

/** Uma data por dia, sem encostar; a do último dia sempre fica ("Today"). */
function dateLabels(
  nodes: readonly ChartNode[],
  { stacked, now }: { stacked: boolean; now: number },
): { x: number; text: string }[] {
  const days: { x: number; text: string }[] = [];
  for (const node of nodes) {
    if (node.match === null) continue;
    const text = dayText(new Date(node.match.date));
    if (days.at(-1)?.text !== text) days.push({ x: node.x, text });
  }
  const latest = days.at(-1);
  const end = nodes.at(-1);
  if (latest === undefined || end === undefined) return [];
  const gap = stacked ? 66 : 84;
  const picked: { x: number; text: string }[] = [];
  for (const day of days) {
    const previous = picked.at(-1);
    if ((previous === undefined || day.x - previous.x >= gap) && end.x - day.x >= gap) {
      picked.push(day);
    }
  }
  const today = latest.text === dayText(new Date(now));
  // No gráfico estreito o último recua para não sair da borda.
  picked.push({ x: end.x - (stacked ? 8 : 0), text: today ? "Today" : latest.text });
  return picked;
}
