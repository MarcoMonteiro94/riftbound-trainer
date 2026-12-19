import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// #894: the desktop side panel overrode the turn log down to 11px/16px and
// 10.5px/28px tools, below --text-small (12.5px/18px) and the phone tools. The
// override now keeps the reading size and lets the toolbar wrap instead.
const matchTable = readFileSync(
  path.resolve(__dirname, "../../../src/app/practice/match-table.module.css"),
  "utf8",
);
const turnLog = readFileSync(
  path.resolve(__dirname, "../../../src/app/practice/turn-log.module.css"),
  "utf8",
);

function ruleBody(css: string, selector: string, from = 0): string {
  const at = css.indexOf(`${selector} {`, from);
  expect(at, selector).toBeGreaterThan(-1);
  return css.slice(at, css.indexOf("}", at));
}

describe("desktop turn log legibility (#894)", () => {
  it("keeps the log lines at --text-small instead of the caption size", () => {
    const body = ruleBody(matchTable, '.logDrawer [data-testid="turn-log"] li', 2300);
    expect(body).toContain("font-size: var(--text-small);");
    expect(body).toContain("line-height: var(--leading-small);");
    expect(body).not.toContain("--text-caption");
    expect(body).not.toContain("line-height: 16px;");
  });

  it("keeps the actor label at --text-small too", () => {
    const body = ruleBody(
      matchTable,
      '.logDrawer [data-testid="turn-log"] li > span:first-child',
      2300,
    );
    expect(body).toContain("font-size: var(--text-small);");
  });

  it("keeps the toolbar wrapping at --text-small instead of shrinking the type", () => {
    const toolbar = ruleBody(matchTable, '.logDrawer [role="toolbar"]', 2300);
    expect(toolbar).toContain("flex-wrap: wrap;");
    expect(toolbar).not.toContain("nowrap");
    const button = ruleBody(matchTable, '.logDrawer [role="toolbar"] > button', 2300);
    expect(button).toContain("font-size: var(--text-small);");
    expect(button).toContain("line-height: var(--leading-small);");
    expect(matchTable).not.toContain("font-size: 10.5px;");
    const tool = ruleBody(turnLog, ".tool");
    expect(tool).toContain("font-size: var(--text-small);");
  });
});
