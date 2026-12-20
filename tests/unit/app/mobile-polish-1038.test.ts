import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// #1038: no celular, a linha de ações do aviso de /cosmetics precisa ocupar a
// mesma largura interna do card (2 botões iguais) e o Play de /decks precisa
// ser um botão de altura normal, sem esticar na vertical.
const root = path.resolve(__dirname, "../../..");
const cosmeticsCss = readFileSync(
  path.join(root, "src/app/cosmetics/cosmetics.module.css"),
  "utf8",
);
const decksCss = readFileSync(path.join(root, "src/app/decks/decks.module.css"), "utf8");

const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");

function ruleBody(css: string, selector: string, from = 0): string {
  for (const match of css.slice(from).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = match[1]!.split(",").map((part) => part.trim());
    if (selectors.includes(selector)) return match[2]!;
  }
  expect.fail(`missing rule: ${selector}`);
}

function rangeOfBlock(css: string, opening: string): { start: number; end: number } {
  const start = css.indexOf(opening);
  expect(start, opening).toBeGreaterThan(-1);
  const open = css.indexOf("{", start);
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    if (css[i] === "{") depth += 1;
    else if (css[i] === "}" && --depth === 0) return { start: open + 1, end: i };
  }
  throw new Error(`Unclosed block: ${opening}`);
}

const cosmetics = stripComments(cosmeticsCss);
const decks = stripComments(decksCss);

describe("cosmetics notice action row (#1038)", () => {
  it("lays the two actions out as two equal grid columns across the card", () => {
    const actions = ruleBody(cosmetics, ".noticeActions");
    expect(actions).toContain("display: grid;");
    expect(actions).toContain("grid-template-columns: repeat(2, minmax(0, 1fr));");
    expect(actions).toContain("width: 100%;");
    expect(actions).toContain("gap: var(--space-2);");
  });

  it("keeps both labels inside their equal buttons without overflow", () => {
    const primary = ruleBody(cosmetics, ".noticeActions > .primary");
    const secondary = ruleBody(cosmetics, ".noticeActions > .secondary");
    for (const body of [primary, secondary]) {
      expect(body).toContain("min-width: 0;");
      expect(body).toContain("width: 100%;");
      expect(body).toContain("white-space: normal;");
    }
  });

  it("stretches Try again to the same full card width", () => {
    expect(ruleBody(cosmetics, ".noticeRetry")).toContain("width: 100%;");
  });
});

describe("decks Play action (#1038)", () => {
  it("keeps Play a normal-height button on desktop instead of stretching with the row", () => {
    const wrap = ruleBody(decks, ".rowWrap");
    expect(wrap).not.toContain("align-items: stretch;");
    expect(wrap).toContain("align-items: center;");
    const play = ruleBody(decks, ".play");
    expect(play).toContain("align-self: center;");
    expect(play).toContain("height: var(--touch-min);");
  });

  it("moves Play to a full-width action bar at the foot of the card on phones", () => {
    const mobile = rangeOfBlock(decks, "@media (max-width: 719.98px) {");
    const scoped = decks.slice(mobile.start, mobile.end);
    const wrap = ruleBody(scoped, ".rowWrap");
    expect(wrap).toContain("flex-direction: column;");
    expect(wrap).toContain("align-items: stretch;");
    const row = ruleBody(scoped, ".rowWrap .row");
    expect(row).toContain("border: 0;");
    const play = ruleBody(scoped, ".rowWrap .play");
    expect(play).toContain("width: 100%;");
    expect(play).toContain("height: var(--touch-min);");
  });
});
