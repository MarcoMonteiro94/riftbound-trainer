// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { obstacleElements } from "@/components/table/card-action";

// #699: the desktop hand now fills the strip under the Base row. A unit's Move
// action may sit over the top of the fan instead of over the units it moves, so
// the hand is an obstacle only for the action of a hand card.
function table() {
  document.body.innerHTML = `
    <div id="table">
      <div data-area="you">
        <div data-card-id="unit-1"><button>Move unit-1</button></div>
        <div data-card-id="unit-2"><button>Move unit-2</button></div>
        <section data-area="hand">
          <ul>
            <li><div data-card-id="hand-1"><button>Select hand-1</button></div></li>
            <li><div data-card-id="hand-2"><button>Select hand-2</button></div></li>
          </ul>
        </section>
      </div>
    </div>`;
  const scope = document.getElementById("table")!;
  const card = (id: string) => scope.querySelector<HTMLElement>(`[data-card-id="${id}"]`)!;
  return { scope, card };
}
const ids = (els: HTMLElement[]) =>
  els.map((el) => el.closest("[data-card-id]")?.getAttribute("data-card-id") ?? "");

afterEach(() => {
  document.body.innerHTML = "";
});

describe("card action obstacles (#699)", () => {
  it("a unit's action avoids the other units, not the hand", () => {
    const { scope, card } = table();
    const found = ids(obstacleElements(scope, card("unit-1")));
    expect(found).toContain("unit-2");
    expect(found).not.toContain("hand-1");
    expect(found).not.toContain("hand-2");
    expect(found).not.toContain("unit-1");
  });

  it("a hand card's action still avoids the rest of the hand and the units", () => {
    const { scope, card } = table();
    const found = ids(obstacleElements(scope, card("hand-1")));
    expect(found).toContain("hand-2");
    expect(found).toContain("unit-1");
    expect(found).not.toContain("hand-1");
  });
});
