// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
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
  seat: "p2",
  isViewer: false,
  title: "Opponent",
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

function renderPlate(options: {
  readonly name: string;
  readonly clock?: string;
  readonly task?: string;
  readonly player?: PlayerView;
}) {
  const plates =
    options.clock === undefined
      ? { p2: { name: options.name } }
      : { p2: { name: options.name, clock: options.clock } };
  act(() =>
    root.render(
      <PlayerNamesProvider plates={plates}>
        <OpponentNameProvider value="Opponent">
          <PlayerPlate player={options.player ?? player()} active task={options.task} />
        </OpponentNameProvider>
      </PlayerNamesProvider>,
    ),
  );
  return container.querySelector<HTMLElement>('[data-testid="player-plate-opponent"]')!;
}

describe("#1272 PlayerPlate task and clock structure", () => {
  it("keeps name, status and clock as separate boxes without adding task text to textContent", () => {
    const plate = renderPlate({
      name: "Maria Fernanda Albuquerq",
      task: "Taking the turn",
      clock: "2:01",
    });
    const name = plate.querySelector<HTMLElement>('[data-testid="player-name"]')!;
    const task = plate.querySelector<HTMLElement>('[data-testid="player-task"]')!;
    const clock = plate.querySelector<HTMLElement>('[data-testid="player-clock"]')!;
    expect(name.textContent).toBe("Maria Fernanda Albuquerq");
    expect(name.title).toBe("Maria Fernanda Albuquerq");
    expect(task.getAttribute("data-label")).toBe("Taking the turn");
    expect(task.getAttribute("aria-hidden")).toBe("true");
    expect(task.textContent).toBe("");
    expect(clock.textContent).toBe("2:01");
    expect(plate.getAttribute("data-task")).toBe("Taking the turn");
    expect(plate.textContent).toBe("Maria Fernanda Albuquerq2:01");
  });

  it("omits the task box without a task and keeps the plate text to the name", () => {
    const plate = renderPlate({ name: "Bot · Normal" });
    expect(plate.querySelector('[data-testid="player-task"]')).toBeNull();
    expect(plate.querySelector('[data-testid="player-clock"]')).toBeNull();
    expect(plate.textContent).toBe("Bot · Normal");
  });
});
