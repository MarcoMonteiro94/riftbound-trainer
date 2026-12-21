import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "../../..");
const css = readFileSync(path.join(root, "src/app/you/you.module.css"), "utf8");

function ruleBody(source: string, selector: string): string {
  const at = source.indexOf(`${selector} {`);
  expect(at, selector).toBeGreaterThan(-1);
  const open = source.indexOf("{", at);
  return source.slice(open + 1, source.indexOf("}", open));
}

describe("/you filter touch targets (#1131)", () => {
  it("gives .filterLink both min-width and min-height from the touch token", () => {
    const body = ruleBody(css, ".filterLink");
    expect(body).toContain("min-height: var(--touch-min);");
    expect(body).toContain("min-width: var(--touch-min);");
    expect(body).toContain("justify-content: center;");
  });
});
