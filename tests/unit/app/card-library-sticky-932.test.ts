import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// #932: /cards cards scrolled between the sticky topbar (54px) and a toolbar
// stuck at top: 60px, leaving a 6px transparent strip over the grid. The toolbar
// sticks at --topbar-height with an opaque background and z-index below the topbar.
const root = path.resolve(__dirname, "../../..");
const cardsCss = readFileSync(path.join(root, "src/app/cards/cards.module.css"), "utf8");
const shellCss = readFileSync(path.join(root, "src/components/shell/SiteShell.module.css"), "utf8");

const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");

function ruleBody(css: string, selector: string, from = 0): string {
  const at = css.indexOf(`${selector} {`, from);
  expect(at, selector).toBeGreaterThan(-1);
  const open = css.indexOf("{", at);
  return css.slice(open + 1, css.indexOf("}", open));
}

function rangeOfBlock(css: string, opening: string): { start: number; end: number } {
  const start = css.indexOf(opening);
  expect(start, opening).toBeGreaterThan(-1);
  const open = css.indexOf("{", start);
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    if (css[i] === "{") depth++;
    else if (css[i] === "}" && --depth === 0) return { start: open, end: i };
  }
  throw new Error(`Unclosed block: ${opening}`);
}

const cards = stripComments(cardsCss);
const shell = stripComments(shellCss);

describe("card library sticky toolbar (#932)", () => {
  it("sticks the toolbar right under the topbar with no gap", () => {
    const desktop = rangeOfBlock(cards, "@media (min-width: 720px) {");
    const scoped = cards.slice(desktop.start, desktop.end);
    const toolbar = ruleBody(scoped, ".toolbar");
    expect(toolbar).toContain("position: sticky;");
    expect(toolbar).toContain("top: var(--topbar-height);");
    expect(toolbar).not.toMatch(/top:\s*60px/);
  });

  it("keeps the topbar sticky at the same height token", () => {
    const topbar = ruleBody(shell, ".topbar");
    expect(topbar).toContain("position: sticky;");
    expect(topbar).toContain("top: 0;");
    expect(topbar).toContain("height: var(--topbar-height);");
    expect(topbar).toContain("background-color: var(--color-bg);");
  });

  it("paints the toolbar with an opaque background across its borders", () => {
    const toolbar = ruleBody(cards, ".toolbar");
    expect(toolbar).toContain("background-color: var(--color-bg);");
    expect(toolbar).toContain("border-top: 1px solid var(--color-border);");
    expect(toolbar).toContain("border-bottom: 1px solid var(--color-border);");
  });

  it("keeps the toolbar above the grid and below the topbar", () => {
    const desktop = rangeOfBlock(cards, "@media (min-width: 720px) {");
    const toolbar = ruleBody(cards.slice(desktop.start, desktop.end), ".toolbar");
    const toolbarZ = Number(toolbar.match(/z-index:\s*(\d+);/)?.[1]);
    const topbarZ = Number(ruleBody(shell, ".topbar").match(/z-index:\s*(\d+);/)?.[1]);
    expect(toolbarZ).toBeGreaterThan(0);
    expect(toolbarZ).toBeLessThan(topbarZ);
  });
});
