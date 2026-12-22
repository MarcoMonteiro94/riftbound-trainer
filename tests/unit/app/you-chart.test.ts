/**
 * Geometria da linha de pontos Ranked (#1311): uma linha por temporada, cor de
 * cada rank, rótulos que nunca se tocam (incluindo Silver→Master no celular) e o
 * resumo para o leitor de tela.
 */
import { describe, expect, it } from "vitest";
import { layoutChart, type ChartLayout } from "@/app/you/you-chart";
import type { UserSeasonPoint } from "@/app/you/you-data";

const NOW = new Date(2026, 11, 22, 18).getTime();

/** Uma partida por `perDay`, subindo de 1500 até passar de Master. */
function climb(count: number, step: number, { month = 12, perDay = 1 } = {}): UserSeasonPoint[] {
  let rating = 1500;
  return Array.from({ length: count }, (_, index) => {
    const before = rating;
    rating += step;
    return {
      id: `${month}-${index}`,
      season: `2026-${String(month).padStart(2, "0")}`,
      date: new Date(2026, month - 1, 1 + Math.floor(index / perDay), 10, index % 50).toISOString(),
      before,
      after: rating,
      result: step > 0 ? "win" : "loss",
      yourLegend: "Annie - Dark Child",
      opponentLegend: "Irelia - Blade Dancer",
      opponentName: "okafor",
    } as const;
  });
}

const CHAR = 7;
/** Caixas aproximadas dos textos como o SVG os desenha (12px). */
function boxes(layout: ChartLayout) {
  const list: { text: string; left: number; right: number; top: number; bottom: number }[] = [];
  const add = (text: string, x: number, y: number, anchor: "start" | "middle" | "end") => {
    const width = text.length * CHAR;
    const left = anchor === "start" ? x : anchor === "middle" ? x - width / 2 : x - width;
    list.push({ text, left, right: left + width, top: y - 10, bottom: y + 2 });
  };
  for (const line of layout.gridlines) {
    add(line.value, line.valueX, line.y + 4, "end");
    add(line.name, line.nameX, line.nameY, layout.stacked ? "end" : "start");
  }
  for (const label of layout.labels) add(label.text, label.x, layout.height - 7, "middle");
  return list;
}

function overlaps(layout: ChartLayout): string[] {
  const all = boxes(layout);
  const hits: string[] = [];
  for (let i = 0; i < all.length; i += 1) {
    for (let j = i + 1; j < all.length; j += 1) {
      const a = all[i]!;
      const b = all[j]!;
      if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) {
        hits.push(`${a.text} × ${b.text}`);
      }
    }
  }
  return hits;
}

const WIDTHS = [
  { width: 300, height: 190, stacked: true },
  { width: 336, height: 190, stacked: true },
  { width: 366, height: 190, stacked: true },
  { width: 500, height: 236, stacked: true },
  { width: 600, height: 236, stacked: false },
  { width: 705, height: 236, stacked: false },
];

describe("ranked points layout", () => {
  it.each(WIDTHS)("keeps every label apart at $width px, Silver to Master", (size) => {
    for (const points of [
      climb(40, 16, { perDay: 2 }), // 1500 → 2140
      climb(3, 8),
      climb(65, -3, { perDay: 3 }),
      climb(1, 12),
      [...climb(20, 6, { month: 11 }), ...climb(20, 22, { month: 12 })],
    ]) {
      const layout = layoutChart({ points, now: NOW, ...size });
      expect(overlaps(layout), `${size.width}px, ${points.length} matches`).toEqual([]);
      for (const box of boxes(layout)) {
        expect(box.left, box.text).toBeGreaterThanOrEqual(0);
        expect(box.right, box.text).toBeLessThanOrEqual(size.width);
      }
    }
  });

  it("draws one line per season, each starting at 1,500", () => {
    const points = [...climb(3, 10, { month: 11 }), ...climb(2, -10, { month: 12 })];
    const layout = layoutChart({ points, width: 600, height: 236, stacked: false, now: NOW });
    expect(layout.paths).toHaveLength(2);
    expect(layout.nodes.map((node) => node.rating)).toEqual([
      1500, 1510, 1520, 1530, 1500, 1490, 1480,
    ]);
    expect(layout.nodes.filter((node) => node.match === null).map((node) => node.season)).toEqual([
      "2026-11",
      "2026-12",
    ]);
    expect(layout.dividers).toHaveLength(1);
    // Os x crescem e ficam dentro da área do gráfico.
    const xs = layout.nodes.map((node) => node.x);
    expect([...xs].sort((a, b) => a - b)).toEqual(xs);
    expect(xs[0]).toBe(layout.plot.left);
    expect(xs.at(-1)).toBe(layout.plot.right);
  });

  it("colours the line by rank and names the rank of each gridline", () => {
    const layout = layoutChart({
      points: climb(10, 25),
      width: 600,
      height: 236,
      stacked: false,
      now: NOW,
    });
    // 1500 → 1750: o limite do próximo rank (Emerald) entra na escala.
    expect(layout.gridlines.map((line) => `${line.value} ${line.name}`)).toEqual([
      "1,800 Emerald",
      "1,700 Platinum",
      "1,600 Gold",
      "1,500 Silver",
    ]);
    expect(layout.stops.map((stop) => stop.tier)).toEqual(
      expect.arrayContaining(["silver", "gold", "platinum"]),
    );
    expect(layout.end.tier).toBe("platinum");
  });

  it("labels the last day Today and summarizes the line for screen readers", () => {
    const today = climb(2, 12).map((point, index) => ({
      ...point,
      date: new Date(2026, 11, 22, 9 + index).toISOString(),
    }));
    const layout = layoutChart({
      points: today,
      width: 600,
      height: 236,
      stacked: false,
      now: NOW,
    });
    expect(layout.labels.at(-1)?.text).toBe("Today");
    expect(layout.summary).toBe(
      "Ranked points from 1,500 to 1,524 over 2 matches. The matches below list every change.",
    );
  });
});
