import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// #1244: a geometria é medida em jogo real/escala nos E2Es (tests/e2e/base-fan-1244.spec.ts
// e tests/e2e/online/base-fan-1244.spec.ts); aqui travamos a regra que põe a carta pronta
// acima da vizinha exausta quando o leque do Base precisa sobrepor as cartas.
const root = path.resolve(__dirname, "../../..");
const tableCss = readFileSync(path.join(root, "src/components/table/table.module.css"), "utf8")
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/\s+/g, " ");

describe("#1244 Base fan exhausted neighbor", () => {
  it("keeps exhausted Base slots under ready slots so they never cover the ready center", () => {
    expect(tableCss).toMatch(
      /\.baseBand \.fan > \.cardSlot:where\(:has\(\.exhausted\)\), \.areaChampion \.fan > \.cardSlot:where\(:has\(\.exhausted\)\) \{ z-index: 0; \}/,
    );
    expect(tableCss).toMatch(
      /\.baseBand \.fan > \.cardSlot:where\(:has\(\.exhausted\):not\(:last-child\)\), \.areaChampion \.fan > \.cardSlot:where\(:has\(\.exhausted\):not\(:last-child\)\) \{ z-index: 1; \}/,
    );
    expect(tableCss).toMatch(
      /\.baseBand \.fan > \.cardSlot:where\(:not\(:has\(\.exhausted\)\)\), \.areaChampion \.fan > \.cardSlot:where\(:not\(:has\(\.exhausted\)\)\) \{ z-index: 2; \}/,
    );
  });

  it("keeps the exhausted Base slot reserving its turned width", () => {
    expect(tableCss).toMatch(
      /\.baseBand \.fan > \.cardSlot:has\(\.exhausted\), \.areaChampion \.fan > \.cardSlot:has\(\.exhausted\) \{ display: flex; align-items: center; justify-content: center; width: var\(--placed-card-height\); height: var\(--placed-card-height\); \}/,
    );
  });
});
