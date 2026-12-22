// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PlayerPlate } from "@/components/table/PlayerPlate";
import { PlayerNamesProvider } from "@/components/table/player-names";
import { OpponentNameProvider } from "@/components/table/opponent-name";
import type { PlayerView } from "@/lib/sim/client";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const player = (over: Partial<PlayerView> = {}): PlayerView => ({
  seat: "p1",
  isViewer: true,
  title: "Player 1",
  points: 0,
  legend: null,
  champion: [],
  base: [],
  runes: [],
  pool: {
    energy: 0,
    universal: 0,
    power: { fury: 0, calm: 0, mind: 0, body: 0, chaos: 0, order: 0 },
  },
  hand: [],
  mainDeckCount: 30,
  mainDeck: null,
  runeDeckCount: 12,
  runeDeckCard: null,
  trash: [],
  banishmentCount: 0,
  banishment: [],
  ...over,
});

function render(spectator: boolean) {
  const plates = spectator
    ? { p1: { name: "Player 1", clock: "9:59" } }
    : { p1: { name: "You", clock: "9:59" } };
  act(() =>
    root.render(
      <PlayerNamesProvider plates={plates}>
        <OpponentNameProvider value="Opponent">
          <PlayerPlate
            player={player({ title: spectator ? "Player 1" : "You" })}
            active
            task="Taking the turn"
            spectator={spectator}
          />
        </OpponentNameProvider>
      </PlayerNamesProvider>,
    ),
  );
  return container.querySelector<HTMLElement>('[data-testid="player-plate-you"]')!;
}

describe("#1276 spectator plate", () => {
  it("marks spectator plates for the compact spectator styles and keeps neutral names", () => {
    const plate = render(true);
    expect(plate.getAttribute("data-spectator")).toBe("true");
    expect(plate.querySelector('[data-testid="player-name"]')?.textContent).toBe("Player 1");
    expect(plate.querySelector('[data-testid="player-clock"]')?.textContent).toBe("9:59");
    expect(plate.getAttribute("aria-label")).toContain("Player 1");
  });

  it("leaves the player's own plate without the spectator marker", () => {
    const plate = render(false);
    expect(plate.getAttribute("data-spectator")).toBeNull();
    expect(plate.querySelector('[data-testid="player-name"]')?.textContent).toBe("You");
  });

  it("keeps plate names LTR so long player names still clip at the end", () => {
    const css = readFileSync(
      path.join(process.cwd(), "src/components/table/player-plate.module.css"),
      "utf8",
    );
    expect(css).not.toMatch(/direction:\s*rtl/);
    expect(css).not.toMatch(/text-align:\s*left/);
    expect(css).toMatch(/text-overflow:\s*ellipsis/);
  });
});
