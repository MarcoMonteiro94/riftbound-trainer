import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "../../..");
const css = readFileSync(path.join(root, "src/app/you/you.module.css"), "utf8");
const primitives = readFileSync(path.join(root, "src/app/primitives.css"), "utf8");

function ruleBody(source: string, selector: string): string {
  const at = source.indexOf(`${selector} {`);
  expect(at, selector).toBeGreaterThan(-1);
  const open = source.indexOf("{", at);
  return source.slice(open + 1, source.indexOf("}", open));
}

describe("/you filter touch targets (#1131)", () => {
  it("gives every mode button and the season select the touch token", () => {
    const button = ruleBody(css, ".page .seg button");
    expect(button).toContain("min-height: var(--touch-min);");
    expect(button).toContain("min-width: 76px;");
    // No telefone os três dividem a largura, sem descer do alvo de toque.
    const phone = css.slice(css.lastIndexOf(".page .seg button {"));
    expect(ruleBody(phone, ".page .seg button")).toContain("min-width: var(--touch-min);");
    // A temporada é um `.select` do kit.
    expect(ruleBody(primitives, "\n.select")).toContain("min-height: var(--touch-min);");
  });
});
