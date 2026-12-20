import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// #1025: o hub /online em 390x844 mantinha Private room e Watch a match em 2
// colunas e o input (width:100% em content-box) passava da borda do card. No
// celular os cards secundários empilham em 1 coluna e os inputs são border-box,
// sem min-width intrínseco, presos ao card.
const css = readFileSync(
  path.resolve(__dirname, "../../../src/app/online/online.module.css"),
  "utf8",
);

const stripComments = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "");

function ruleBody(source: string, selector: string, from = 0): string {
  for (const match of source.slice(from).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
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

describe("online hub mobile layout (#1025)", () => {
  it("keeps the desktop two-column friend cards", () => {
    const friendGrid = ruleBody(clean, ".friendGrid");
    expect(friendGrid).toContain("grid-template-columns: repeat(2, minmax(0, 1fr));");
  });

  it("stacks Private room and Watch a match in one column on phones", () => {
    const mobile = rangeOfBlock(clean, "@media (max-width: 720px) {");
    for (const selector of [".friendGrid", ".subgrid", ".pickerList"]) {
      const body = ruleBody(mobile, selector);
      expect(body, selector).toContain("grid-template-columns: minmax(0, 1fr);");
    }
  });

  it("sizes inputs inside the card without content-box overflow", () => {
    const input = ruleBody(clean, ".input");
    expect(input).toContain("width: 100%;");
    expect(input).toContain("box-sizing: border-box;");
    expect(input).toContain("min-width: 0;");
    expect(input).toContain("max-width: 100%;");
  });

  it("keeps the inline form and its field shrinkable", () => {
    expect(ruleBody(clean, ".inlineForm")).toContain("min-width: 0;");
    expect(ruleBody(clean, ".field")).toContain("min-width: 0;");
  });
});
