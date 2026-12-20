import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// #1073: contrato estrutural do layout de telefone. A geometria em si é medida
// em jogo real nos E2Es (tests/e2e/real-play/hand-layout-1073.spec.ts e
// tests/e2e/hand-dock-1073.spec.ts); aqui travamos as regras que mantêm a mão
// fora da barra/menu e a Base lotada sem empurrar as bandas.
const root = path.resolve(__dirname, "../../..");
const read = (file: string) =>
  readFileSync(path.join(root, file), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\s+/g, " ");

const matchCss = read("src/app/practice/match-table.module.css");
const tableCss = read("src/components/table/table.module.css");

describe("#1073 phone hand dock and crowded Base", () => {
  it("portrait phones fix the hand above the 46px rail and reserve its measured height", () => {
    expect(matchCss).toMatch(
      /@media \(max-width: 899\.98px\) and \(min-height: 501px\) \{ \.table\[data-testid="match-table"\] \[data-area="hand"\] \{ [^}]*position: fixed;[^}]*bottom: calc\(46px \+ 2px \+ env\(safe-area-inset-bottom\)\);[^}]*\}/,
    );
    expect(matchCss).toMatch(
      /@media \(max-width: 899\.98px\) and \(min-height: 501px\) \{ [^@]*\[data-area="field"\] \{ [^}]*padding-top: 0;[^}]*padding-bottom: calc\(46px \+ 2px \+ var\(--hand-dock-height, 81px\) \+ env\(safe-area-inset-bottom\)\);/,
    );
  });

  it("landscape phones dock the hand over the centre column and reserve its height there", () => {
    expect(matchCss).toMatch(
      /@media \(max-height: 500px\) and \(min-width: 640px\) \{ \.table\[data-testid="match-table"\] \[data-area="hand"\] \{ [^}]*position: fixed;[^}]*right: calc\(44px \+ 166px \+ 2px\);[^}]*bottom: calc\(2px \+ env\(safe-area-inset-bottom\)\);[^}]*left: calc\(2px \+ 38px\);/,
    );
    expect(matchCss).toMatch(
      /@media \(max-height: 500px\) and \(min-width: 640px\) \{ [^@]*\[data-area="you"\] \{ padding-bottom: calc\(var\(--hand-dock-height, 68px\) \+ 6px\);/,
    );
  });

  it("phones keep a wide Base in its band as a compact single scrollable row", () => {
    expect(tableCss).toMatch(
      /@media \(max-width: 899\.98px\) and \(min-height: 501px\) \{ \.table \.handZone \{ --fan-drop-scale: 0; \}/,
    );
    expect(tableCss).toMatch(
      /@media \(max-width: 899\.98px\) and \(min-height: 501px\) \{ \.table \.handZone \{ --fan-drop-scale: 0; \} \.playerYou \.playerRow:has\(\.baseBand \.fan\[data-wide="rows"\]\) \{ grid-template-columns: 44% minmax\(0, 1fr\); grid-template-areas: "runes base" "runes corner"; \}/,
    );
    expect(tableCss).toMatch(
      /\.baseBand \.fan\[data-wide="rows"\] \{ --base-gap: 2px; flex-wrap: nowrap; gap: 4px 2px; overflow-x: auto;/,
    );
    expect(tableCss).toMatch(
      /@media \(max-height: 500px\) and \(min-width: 640px\) \{ \.playerYou \.playerRow:has\(\.baseBand \.fan\[data-wide="rows"\]\) \{ grid-template-columns: auto minmax\(0, 1fr\) auto; grid-template-areas: "runes base corner"; \}/,
    );
  });
});
