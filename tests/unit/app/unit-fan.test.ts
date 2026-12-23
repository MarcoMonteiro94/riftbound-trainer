import { describe, expect, it } from "vitest";
import { fanRow, unitFanLayout } from "@/components/table/unit-fan";

const VIEWS = [
  { name: "844x390", w: 40.9, h: 57, row: 94, rows: 135.5, height: 74.8 },
  { name: "390x844", w: 49.7, h: 69.2, row: 177, rows: 177, height: 94.3 },
  { name: "360x740", w: 43.4, h: 60.5, row: 162, rows: 162, height: 69.4 },
  { name: "1440x900", w: 55.9, h: 77.9, row: 441, rows: 441, height: 79 },
] as const;

const patterns = ["R", "E", "RE", "ER", "RRE", "ERE", "RER"] as const;

describe("fanRow", () => {
  it("lays cards side by side with the gap while they fit", () => {
    const row = fanRow([100, 100, 100], 400, 4);
    expect(row.step).toBeNull();
    expect(row.offsets).toEqual([0, 104, 208]);
    expect(row.visible).toEqual([100, 100, 100]);
    expect(row.width).toBe(308);
  });

  it("overlaps with one shared step that never passes the row", () => {
    const row = fanRow([100, 100, 100, 100], 250, 4);
    expect(row.step).not.toBeNull();
    expect(row.width).toBeCloseTo(250, 1);
    expect(row.visible.slice(0, 3).every((v) => v > 0 && v < 100)).toBe(true);
    expect(row.visible[3]).toBe(100);
  });
});

describe("unitFanLayout (#1341)", () => {
  for (const view of VIEWS) {
    for (let count = 1; count <= 10; count++) {
      for (const pattern of patterns) {
        const exhausted = pattern
          .repeat(10)
          .slice(0, count)
          .split("")
          .map((c) => c === "E");
        it(`${view.name}: ${count} units (${pattern}) keep a visible strip and fit`, () => {
          const layout = unitFanLayout({
            availableWidth: view.row,
            rowsWidth: view.rows,
            availableHeight: view.height,
            cardWidth: view.w,
            cardHeight: view.h,
            items: exhausted.map((flag) => ({ exhausted: flag })),
          });
          expect(layout.placements).toHaveLength(count);
          expect(layout.rows.length).toBeGreaterThanOrEqual(1);
          expect(layout.rows.length).toBeLessThanOrEqual(2);
          expect(layout.height).toBeLessThanOrEqual(view.height + 0.5);
          for (const placement of layout.placements) {
            expect(placement.width).toBeGreaterThanOrEqual(24 - 0.05);
            expect(placement.visible).toBeGreaterThanOrEqual(24 - 0.05);
            expect(placement.left).toBeGreaterThanOrEqual(-0.05);
            const widthOfRow = layout.wide && view.rows !== view.row ? view.rows : view.row;
            expect(placement.left + placement.width).toBeLessThanOrEqual(widthOfRow + 0.6);
          }
          for (const row of layout.rows) {
            const last = row.visible[row.visible.length - 1]!;
            expect(last).toBeCloseTo(row.widths[row.widths.length - 1]!, 5);
          }
        });
      }
    }
  }

  it("leaves <=4 units to the existing layout at full size", () => {
    const layout = unitFanLayout({
      availableWidth: 177,
      availableHeight: 94.3,
      cardWidth: 49.7,
      cardHeight: 69.2,
      items: [false, true, false, true].map((flag) => ({ exhausted: flag })),
    });
    expect(layout.scale).toBe(1);
    expect(layout.rows).toHaveLength(1);
    expect(layout.rows[0]!.step).not.toBeNull();
  });

  it("keeps the 844x390 six mixed units visible with a 24px strip", () => {
    const layout = unitFanLayout({
      availableWidth: 94,
      rowsWidth: 135.5,
      availableHeight: 74.8,
      cardWidth: 40.9,
      cardHeight: 57,
      items: [true, false, true, false, true, false].map((flag) => ({ exhausted: flag })),
    });
    expect(layout.rows).toHaveLength(2);
    for (const placement of layout.placements) {
      expect(placement.visible).toBeGreaterThanOrEqual(24);
    }
  });

  it("splits ten units into two rows on the narrow phones", () => {
    for (const view of VIEWS.filter((v) => v.name !== "1440x900")) {
      const layout = unitFanLayout({
        availableWidth: view.row,
        rowsWidth: view.rows,
        availableHeight: view.height,
        cardWidth: view.w,
        cardHeight: view.h,
        items: Array.from({ length: 10 }, (_, i) => ({ exhausted: i % 3 === 0 })),
      });
      expect(layout.rows, view.name).toHaveLength(2);
      expect(layout.rows[0]!.indices.length + layout.rows[1]!.indices.length).toBe(10);
    }
  });

  it("fits ten units in one row on the 1440 desktop without shrinking", () => {
    const layout = unitFanLayout({
      availableWidth: 441,
      availableHeight: 79,
      cardWidth: 55.9,
      cardHeight: 77.9,
      items: Array.from({ length: 10 }, (_, i) => ({ exhausted: i === 2 || i === 7 })),
    });
    expect(layout.scale).toBe(1);
    expect(layout.rows).toHaveLength(1);
    for (const placement of layout.placements) {
      expect(placement.visible).toBeGreaterThanOrEqual(24);
    }
  });

  it("treats a pile as one item: the top card keeps 24px while the edges sit behind it", () => {
    const layout = unitFanLayout({
      availableWidth: 135.5,
      availableHeight: 74.8,
      cardWidth: 40.9,
      cardHeight: 57,
      items: [
        { exhausted: false },
        { exhausted: true },
        { exhausted: false, pileEdges: 2 },
        { exhausted: false },
        { exhausted: false },
        { exhausted: false },
        { exhausted: false },
      ],
    });
    expect(layout.feasible).toBe(true);
    const pile = layout.placements[2]!;
    expect(pile.width).toBeCloseTo(pile.visualWidth + 8, 0);
    expect(pile.topVisible).toBeGreaterThanOrEqual(24 - 0.05);
    expect(pile.visible).toBeGreaterThanOrEqual(pile.topVisible);
  });

  it("recuos de Facedown reduzem a largura sem sair da área", () => {
    const layout = unitFanLayout({
      availableWidth: 135.5,
      rowsWidth: 135.5,
      availableHeight: 74.8,
      cardWidth: 40.9,
      cardHeight: 57,
      insetLeft: 47,
      minVisible: 24,
      items: [false, false, true, false, true].map((exhausted) => ({ exhausted })),
    });
    expect(layout.feasible).toBe(true);
    for (const placement of layout.placements) {
      expect(placement.left).toBeGreaterThanOrEqual(47 - 0.05);
      expect(placement.left + placement.width).toBeLessThanOrEqual(135.5 + 0.5);
      expect(placement.topVisible).toBeGreaterThanOrEqual(24 - 0.05);
    }
  });

  describe("unitFanLayout: celular deitado (844x390) com fileira larga (#1341 revisão)", () => {
    const W = 40.89;
    const H = 56.97;
    const base = {
      cardWidth: W,
      cardHeight: H,
      availableHeight: 75,
      gap: 4,
      minVisible: 24.2,
      rowGap: 1,
    };
    const items = (pattern: string) => [...pattern].map((flag) => ({ exhausted: flag === "E" }));
    const rounded = (value: number) => Math.round(value);

    it("board-1440, 4 suas (um lado só): 41 / 39 numa fileira larga", () => {
      const layout = unitFanLayout({
        ...base,
        availableWidth: 94,
        rowsWidth: 157,
        items: items("ERRR"),
      });
      expect(layout.rows).toHaveLength(1);
      expect(layout.wide).toBe(true);
      expect(rounded(layout.cardWidth)).toBe(41);
      expect(rounded(Math.min(...layout.placements.map((p) => p.topVisible)))).toBe(39);
    });

    it("crowded, 5 suas (um lado só): 41 / 29 numa fileira larga", () => {
      const layout = unitFanLayout({
        ...base,
        availableWidth: 94,
        rowsWidth: 157,
        items: items("ERRRR"),
      });
      expect(layout.rows).toHaveLength(1);
      expect(layout.wide).toBe(true);
      expect(rounded(layout.cardWidth)).toBe(41);
      expect(rounded(Math.min(...layout.placements.map((p) => p.topVisible)))).toBe(29);
    });

    it("4 suas com oponente no campo: 41 / 32 numa fileira larga", () => {
      const layout = unitFanLayout({
        ...base,
        availableWidth: 94,
        rowsWidth: 135.5,
        items: items("ERRR"),
      });
      expect(layout.rows).toHaveLength(1);
      expect(layout.wide).toBe(true);
      expect(rounded(layout.cardWidth)).toBe(41);
      expect(rounded(Math.min(...layout.placements.map((p) => p.topVisible)))).toBe(32);
    });

    it("5 suas com oponente no campo: 35 / 25 numa fileira larga", () => {
      const layout = unitFanLayout({
        ...base,
        availableWidth: 94,
        rowsWidth: 135.5,
        items: items("ERRRR"),
      });
      expect(layout.rows).toHaveLength(1);
      expect(layout.wide).toBe(true);
      expect(rounded(layout.cardWidth)).toBe(35);
      expect(rounded(Math.min(...layout.placements.map((p) => p.topVisible)))).toBe(25);
    });

    it("4 do oponente com Facedown, só ele: 35 / 25 depois do Facedown", () => {
      const layout = unitFanLayout({
        ...base,
        availableWidth: 94,
        rowsWidth: 157,
        insetLeft: 46,
        items: items("ERRR"),
      });
      expect(layout.rows).toHaveLength(1);
      expect(layout.wide).toBe(true);
      expect(rounded(layout.cardWidth)).toBe(35);
      expect(rounded(Math.min(...layout.placements.map((p) => p.topVisible)))).toBe(25);
      for (const placement of layout.placements) {
        expect(placement.left).toBeGreaterThanOrEqual(46 - 0.01);
      }
    });

    it("3 do oponente com Facedown, dois lados: 39 / 25", () => {
      const layout = unitFanLayout({
        ...base,
        availableWidth: 94,
        rowsWidth: 135.5,
        insetLeft: 46,
        items: items("ERR"),
      });
      expect(layout.rows).toHaveLength(1);
      expect(layout.wide).toBe(true);
      expect(rounded(layout.cardWidth)).toBe(39);
      expect(rounded(Math.min(...layout.placements.map((p) => p.topVisible)))).toBe(25);
    });

    it("6 ou mais de cada lado, e 5 do oponente com Facedown, seguem em duas fileiras de 27", () => {
      for (const input of [
        { rowsWidth: 135.5, insetLeft: 0, pattern: "ERRERR" },
        { rowsWidth: 135.5, insetLeft: 46, pattern: "ERRRR" },
      ]) {
        const layout = unitFanLayout({
          ...base,
          availableWidth: 94,
          rowsWidth: input.rowsWidth,
          insetLeft: input.insetLeft,
          items: items(input.pattern),
        });
        expect(layout.rows).toHaveLength(2);
        expect(layout.wide).toBe(true);
        expect(rounded(layout.cardWidth)).toBe(27);
        expect(Math.min(...layout.placements.map((p) => p.topVisible))).toBeGreaterThanOrEqual(
          24.2 - 0.05,
        );
      }
    });

    it("fora de 844x390 (largura normal igual à larga) o resultado continua o mesmo", () => {
      const layout = unitFanLayout({
        availableWidth: 177,
        rowsWidth: 177,
        availableHeight: 94.3,
        cardWidth: 49.7,
        cardHeight: 69.2,
        gap: 4,
        minVisible: 24.2,
        rowGap: 1,
        items: items("RRERRR"),
      });
      expect(layout.rows).toHaveLength(1);
      expect(layout.cardWidth).toBeCloseTo(49.7 * layout.scale, 5);
      expect(Math.min(...layout.placements.map((p) => p.topVisible))).toBeGreaterThanOrEqual(
        24.2 - 0.05,
      );
    });
  });
});

describe("unitFanLayout: um lado só (#1341)", () => {
  const items = (count: number) =>
    Array.from({ length: count }, (_, i) => ({ exhausted: i % 3 === 1 }));
  const minTop = (layout: ReturnType<typeof unitFanLayout>) =>
    Math.min(...layout.placements.map((p) => p.topVisible));

  for (const count of [9, 10]) {
    it(`retrato 360x740, ${count} unidades: rowGap -4 dá duas fileiras com 24px`, () => {
      const layout = unitFanLayout({
        availableWidth: 162,
        rowsWidth: 162,
        availableHeight: 65.5,
        cardWidth: 43.4,
        cardHeight: 60.5,
        items: items(count),
        minVisible: 24.2,
        rowGap: -4,
      });
      expect(layout.feasible).toBe(true);
      expect(layout.rows).toHaveLength(2);
      expect(layout.height).toBeLessThanOrEqual(65.5 + 0.01);
      expect(minTop(layout)).toBeGreaterThanOrEqual(24);
    });

    it(`844x390 com Facedown (fileira de 142px), ${count} unidades: faixa de 24px`, () => {
      const layout = unitFanLayout({
        availableWidth: 94,
        rowsWidth: 142,
        availableHeight: 131,
        cardWidth: 40.89,
        cardHeight: 56.97,
        items: items(count),
        minVisible: 24.2,
        rowGap: 1,
      });
      expect(layout.feasible).toBe(true);
      expect(layout.width).toBeLessThanOrEqual(142 + 0.01);
      expect(minTop(layout)).toBeGreaterThanOrEqual(24);
    });
  }
});

// #1396: retrato, só o oponente tem unidades e há Facedown ao lado delas. A fileira ao
// lado do Facedown tem 114px (360x740) ou 129px (390x844); abaixo dele cabe a largura toda.
describe("unitFanLayout: fileira de baixo sob o Facedown (#1396)", () => {
  const PORTRAIT = [
    { name: "360x740", row: 114, w: 43.4, h: 60.5, height: 110, minTop: 50 },
    { name: "390x844", row: 129, w: 49.7, h: 69.2, height: 157, minTop: 55 },
  ];
  const EXTEND = 48;

  for (const view of PORTRAIT) {
    for (const count of [9, 10]) {
      for (const pattern of ["R", "E", "RE", "RER"]) {
        it(`${view.name}: ${count} units (${pattern}) keep 24px`, () => {
          const layout = unitFanLayout({
            availableWidth: view.row,
            rowsWidth: view.row,
            availableHeight: view.height,
            cardWidth: view.w,
            cardHeight: view.h,
            minVisible: 24.2,
            rowGap: -4,
            lowerRow: { extend: EXTEND, minTop: view.minTop },
            items: [...pattern.repeat(10).slice(0, count)].map((flag) => ({
              exhausted: flag === "E",
            })),
          });
          expect(layout.feasible).toBe(true);
          expect(layout.height).toBeLessThanOrEqual(view.height + 0.01);
          for (const placement of layout.placements) {
            expect(placement.topVisible).toBeGreaterThanOrEqual(24);
            expect(placement.left + placement.width).toBeLessThanOrEqual(view.row + 0.01);
            if (placement.row === 0) {
              expect(placement.left).toBeGreaterThanOrEqual(-0.01);
            } else {
              expect(placement.left).toBeGreaterThanOrEqual(-EXTEND - 0.01);
              expect(placement.top).toBeGreaterThanOrEqual(view.minTop - 0.01);
            }
          }
        });
      }
    }
  }
});
