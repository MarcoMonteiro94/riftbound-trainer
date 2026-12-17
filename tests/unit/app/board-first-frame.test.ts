import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { BOARD_CANVAS_MEDIA } from "@/components/table/board-canvas";

// #701: before use-board-canvas measures the field (server HTML, first frames) the desktop
// board must not paint unscaled; on a phone the board never waits for a scale.
const css = readFileSync(join(process.cwd(), "src/app/practice/match-table.module.css"), "utf8");

/** The body of each `@media <query> { ... }` block with that exact query. */
function mediaBlocks(query: string): string[] {
  const blocks: string[] = [];
  const head = `@media ${query} {`;
  let from = css.indexOf(head);
  while (from !== -1) {
    let depth = 0;
    let i = from + head.length - 1;
    for (; i < css.length; i += 1) {
      if (css[i] === "{") depth += 1;
      else if (css[i] === "}") {
        depth -= 1;
        if (depth === 0) break;
      }
    }
    blocks.push(css.slice(from + head.length, i));
    from = css.indexOf(head, i);
  }
  return blocks;
}

const UNMEASURED = '.field:not([data-canvas]) [data-testid="table"]';

describe("board first frame", () => {
  it("keeps the desktop board transparent until the canvas scale is set", () => {
    const rule = mediaBlocks(BOARD_CANVAS_MEDIA)
      .map((block) => {
        const at = block.indexOf(`${UNMEASURED} {`);
        return at === -1 ? null : block.slice(at, block.indexOf("}", at));
      })
      .find((found) => found !== null);
    expect(rule).toBeDefined();
    expect(rule).toMatch(/opacity:\s*0\s*;/);
  });

  it("never hides the board outside the desktop canvas layout", () => {
    const desktop = mediaBlocks(BOARD_CANVAS_MEDIA).join("\n");
    const total = css.split(UNMEASURED).length - 1;
    const inDesktop = desktop.split(UNMEASURED).length - 1;
    expect(total).toBe(1);
    expect(inDesktop).toBe(1);
  });
});
