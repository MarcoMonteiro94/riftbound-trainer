import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// #790: your own Facedown card sits at the top-left of its battlefield. Its HandCard
// wrapper was wider than the 55% facedown card, pushing the card and its Auto pay chip
// outside the battlefield's overflow clip (the staged card looked squashed and Auto pay
// could not be clicked). The wrapper now matches the facedown card, so the card lines up
// with the Facedown Zone and the Auto pay chip centre stays inside the battlefield. The
// geometry and click are proven in tests/e2e/real-play/facedown-autopay.spec.ts; here the
// CSS contract.
const tableCss = readFileSync(join(process.cwd(), "src/components/table/table.module.css"), "utf8");
const playCss = readFileSync(join(process.cwd(), "src/components/table/play.module.css"), "utf8");
const battlefieldSource = readFileSync(
  join(process.cwd(), "src/components/table/Battlefield.tsx"),
  "utf8",
);

function block(css: string, selector: string) {
  const at = css.lastIndexOf(`${selector} {`);
  expect(at, selector).toBeGreaterThan(-1);
  return css.slice(at, css.indexOf("}", at));
}

describe("Facedown card Auto pay layout contract (#790)", () => {
  it("sizes the facedown wrapper to the 55% card, not the full board card", () => {
    const facedown = block(tableCss, ".facedown");
    expect(facedown).toContain("--facedown-card-w: calc(var(--placed-card-width) * 0.55);");
    expect(facedown).toContain("--facedown-col: max(var(--facedown-card-w), 44px);");
    expect(block(tableCss, ".facedown .card")).toContain("width: var(--facedown-card-w);");
    expect(block(tableCss, ".facedown > .facedownSlot")).toContain(
      "width: var(--facedown-card-w);",
    );
    expect(battlefieldSource).toContain("className={styles.facedownSlot}");
  });

  it("keeps the card centre free so a second tap still deselects it", () => {
    expect(playCss).not.toContain(".boardCard .autoPay");
  });
});
