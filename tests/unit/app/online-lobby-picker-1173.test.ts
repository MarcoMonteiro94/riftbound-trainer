import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// #1173: no lobby em paisagem 844x390 o picker não pode ficar em 2 colunas de
// ~112px dentro da coluna direita. A folha de largura total usa 2 colunas
// iguais (minmax(0, 1fr)) e esconde o restante do lobby enquanto está aberta.
const css = readFileSync(
  path.resolve(__dirname, "../../../src/app/online/online.module.css"),
  "utf8",
);

const stripComments = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "");

function ruleBody(source: string, selector: string): string {
  for (const match of source.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = match[1]!.split(",").map((part) => part.trim());
    if (selectors.includes(selector)) return match[2]!;
  }
  expect.fail(`missing rule: ${selector}`);
}

function rangeOfBlock(source: string, opening: string): string {
  const start = source.indexOf(opening);
  expect(start, opening).toBeGreaterThan(-1);
  const open = source.indexOf("{", start);
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === "{") depth += 1;
    else if (source[i] === "}" && --depth === 0) return source.slice(open + 1, i);
  }
  throw new Error(`Unclosed block: ${opening}`);
}

const clean = stripComments(css);
const landscape = rangeOfBlock(clean, "@media (max-width: 979.98px) and (max-height: 500px) {");

describe("landscape lobby deck picker sheet (#1173)", () => {
  it("makes the lobby one full-width block while the picker is open", () => {
    const open = ruleBody(landscape, '.lobby[data-picker-open="true"]');
    expect(open).toContain("display: block;");
    expect(open).toContain("max-width: 100%;");
    expect(ruleBody(landscape, '.lobby[data-picker-open="true"] .lobbyGrid')).toContain(
      "display: block;",
    );
  });

  it("hides the rest of the lobby so only the picker remains", () => {
    expect(ruleBody(landscape, '.lobby[data-picker-open="true"] > :not(.lobbyGrid)')).toContain(
      "display: none;",
    );
    expect(ruleBody(landscape, '.lobby[data-picker-open="true"] .lobbyBody')).toContain(
      "display: none;",
    );
    expect(
      ruleBody(
        landscape,
        '.lobby[data-picker-open="true"] .lobbyReady > :not([data-testid="deck-picker"])',
      ),
    ).toContain("display: none;");
  });

  it("gives the picker full width with equal columns and an internal scroll fallback", () => {
    const list = ruleBody(landscape, '.lobby[data-picker-open="true"] .pickerList');
    expect(list).toContain("grid-template-columns: repeat(2, minmax(0, 1fr));");
    expect(list).toContain("overflow-y: auto;");
    expect(ruleBody(landscape, '.lobby[data-picker-open="true"] .picker')).toContain(
      "max-height: calc(100dvh - 16px);",
    );
  });
});
