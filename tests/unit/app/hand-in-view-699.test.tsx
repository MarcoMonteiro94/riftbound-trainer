// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MatchProvider } from "@/lib/sim/client/react";
import { createScenarioController } from "@/lib/sim/client";
import { PlayTable } from "@/components/table/PlayTable";

// #699: on a desktop the whole hand sits inside the board (no bleed past the
// bottom edge) and its cards are larger than the placed ones. The geometry is
// measured by tests/e2e/hand-in-view.spec.ts; here the CSS contract and the
// hook it keys on.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const css = readFileSync(join(process.cwd(), "src/app/practice/match-table.module.css"), "utf8");

/** The body of the first rule whose selector is exactly `selector`, after `from`. */
function ruleBody(selector: string, from = 0) {
  const at = css.indexOf(`${selector} {`, from);
  expect(at, selector).toBeGreaterThan(-1);
  return css.slice(at, css.indexOf("}", at));
}

describe("desktop hand fits the board (#699)", () => {
  const desktop = css.indexOf("#699");

  it("drops the bottom bleed and draws hand cards 10% larger", () => {
    const body = ruleBody('.table [data-area="you"] [data-area="hand"]', desktop);
    expect(body).toContain("margin-bottom: 0;");
    expect(body).toContain("--hand-card-width: calc(var(--card-width) * 1.1);");
    expect(body).toContain("--hand-card-height: calc(var(--card-width) * 1.1 * 1.393);");
  });

  it("keeps the placed size and the old bleed when a Playable from strip takes the slack", () => {
    const body = ruleBody(
      '.table [data-area="you"]:has([data-area="play-from-zone"]) [data-area="hand"]',
      desktop,
    );
    expect(body).toContain("--hand-card-width: var(--card-width);");
    expect(body).toContain("margin-bottom: calc(var(--hand-card-height) * -0.26);");
  });
});

describe("the Playable from strip carries the hook the hand rule keys on", () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("marks the strip in your band and nothing in a plain match", () => {
    const render = (scenario: Parameters<typeof createScenarioController>[0]) =>
      act(() =>
        root.render(
          <MatchProvider controller={createScenarioController(scenario)}>
            <PlayTable />
          </MatchProvider>,
        ),
      );
    render("flow-from-trash");
    const strip = container.querySelector('[data-area="play-from-zone"]');
    expect(strip?.getAttribute("aria-label")).toBe("Playable from Trash");
    expect(strip?.closest('[data-area="you"]')).not.toBeNull();
    render("main-three-runes");
    expect(container.querySelector('[data-area="play-from-zone"]')).toBeNull();
  });
});
