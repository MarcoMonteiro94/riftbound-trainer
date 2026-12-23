// @vitest-environment jsdom
/** #1424: a tela do replay, com uma partida bot × bot gravada. */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ReplayPlayer } from "@/app/replay/replay-player";
import { loadReplayTimeline, type MatchReplay, type ReplayTimeline } from "@/lib/sim/replay";
import { buildReplayModel, type ReplayModel } from "@/lib/sim/replay/player-model";
import { replayFrame, replayTable } from "@/lib/sim/replay/table";
import type { CardDefinitionMap, Seat } from "@/lib/sim/engine";
import { recordedMatch } from "../replay/support/matches";

const NAMES = { p1: "Marco", p2: "Rival" };

let replay: MatchReplay;
let defs: CardDefinitionMap;
let timeline: ReplayTimeline;
let model: ReplayModel;

beforeAll(async () => {
  ({ replay, defs } = await recordedMatch(1, "heuristic"));
  timeline = loadReplayTimeline(replay, { viewer: "p1", defs });
  model = buildReplayModel(timeline, replay.intents.length + 1);
}, 30_000);

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let mounted: { host: HTMLElement; root: Root } | null = null;
afterEach(() => {
  act(() => mounted?.root.unmount());
  mounted?.host.remove();
  mounted = null;
});

function show(viewer: Seat = "p1", from: ReplayTimeline = timeline) {
  const host = document.body.appendChild(document.createElement("div"));
  const reactRoot = createRoot(host);
  mounted = { host, root: reactRoot };
  act(() =>
    reactRoot.render(
      <ReplayPlayer
        timeline={from}
        frameAt={(step, openHands) =>
          replayFrame(from.stateAt(step), { replay, defs, names: NAMES, viewer, openHands })
        }
        model={buildReplayModel(from, replay.intents.length + 1)}
        names={NAMES}
        viewer={viewer}
        spectator={false}
        backHref="/play"
      />,
    ),
  );
}

const query = <T extends Element = HTMLElement>(selector: string) =>
  document.querySelector<T>(selector)!;
const click = (selector: string) => act(() => void query(selector).click());
const root = () => query('[data-testid="replay"]');
const playIndex = () => Number(root().dataset.play);
const key = (name: string, shiftKey = false) =>
  act(() => void window.dispatchEvent(new KeyboardEvent("keydown", { key: name, shiftKey })));

describe("replay screen (#1424)", () => {
  it("seats the viewer at the bottom, also for the p2 player", () => {
    show("p2");
    expect(query('[data-area="you"]').getAttribute("data-seat")).toBe("p2");
    expect(query('[data-area="opponent"]').getAttribute("data-seat")).toBe("p1");
    // O placar do registro vem na mesma ordem do resto da tela: quem assiste primeiro.
    const scored = model.plays.findIndex((play) => play.scored && play.score.p1 !== play.score.p2);
    const { score } = model.plays[scored]!;
    expect(query(`[data-testid="replay-log"] [data-play="${scored}"] em`).textContent).toBe(
      `${score.p2}–${score.p1}`,
    );
  });

  it("walks plays and moments from the keyboard and ends on the result", () => {
    show();
    key("ArrowRight");
    expect(playIndex()).toBe(1);
    key("ArrowRight", true);
    expect(playIndex()).toBe(model.moments.find((moment) => moment.play > 1)!.play);
    key("ArrowLeft");
    key("Home");
    expect(playIndex()).toBe(0);
    key("End");
    expect(playIndex()).toBe(model.plays.length - 1);
    const result = query('[data-testid="replay-result"]');
    const { score } = model.plays.at(-1)!;
    expect(query('[data-testid="replay-score-bottom"]').textContent).toBe(String(score.p1));
    expect(query('[data-testid="replay-score-top"]').textContent).toBe(String(score.p2));
    expect(result.textContent).toContain("Watch again");
    expect(result.textContent).toContain("Back to matches");
  });

  it("plays one play every 1.5 s at 1x and stops while the tab is hidden", () => {
    vi.useFakeTimers();
    try {
      show();
      key(" ");
      for (const expected of [1, 2]) {
        act(() => void vi.advanceTimersByTime(1500));
        expect(playIndex()).toBe(expected);
      }
      const visibility = vi.spyOn(document, "visibilityState", "get");
      visibility.mockReturnValue("hidden");
      act(() => void document.dispatchEvent(new Event("visibilitychange")));
      act(() => void vi.advanceTimersByTime(10_000));
      expect(playIndex()).toBe(2);
      visibility.mockReturnValue("visible");
      act(() => void document.dispatchEvent(new Event("visibilitychange")));
      act(() => void vi.advanceTimersByTime(1500));
      expect(playIndex()).toBe(3);
      visibility.mockRestore();
    } finally {
      vi.useRealTimers();
    }
  });

  it("removes a hidden hand from the whole document, names included", () => {
    // Um nome que só a mão do oponente tem: nem o log nem a mesa o citam.
    const said = model.plays.flatMap((play) => play.lines.map((line) => line.text)).join("\n");
    let found: { play: number; name: string } | undefined;
    for (let play = 1; play < model.plays.length && !found; play += 1) {
      const state = timeline.stateAt(model.plays[play]!.step);
      const options = { replay, defs, names: NAMES, viewer: "p1" as const };
      const hidden = JSON.stringify(replayTable(state, { ...options, openHands: false }).table);
      const open = replayTable(state, { ...options, openHands: true }).table;
      const card = open.opponent.hand.find(
        (item) => !said.includes(item.name) && !hidden.includes(item.name),
      );
      if (card) found = { play, name: card.name };
    }
    expect(found).toBeDefined();
    show();
    for (let play = 0; play < found!.play; play += 1) key("ArrowRight");
    expect(document.body.innerHTML).toContain(found!.name);
    click('button[aria-label="Opponent’s hand"]');
    expect(document.body.innerHTML).not.toContain(found!.name);
  });

  it("shows a Battlefield on the Chain as the landscape card it is", () => {
    const play = model.plays.findIndex((item) => {
      const view = timeline.stateAt(item.step);
      const source = view.chain.items.at(-1)?.sourceId;
      return source !== undefined && defs[view.cards[source]!.defId]?.type === "battlefield";
    });
    expect(play).toBeGreaterThan(0);
    show();
    for (let at = 0; at < play; at += 1) key("ArrowRight");
    expect(query('[data-testid="replay-chain"]').hasAttribute("data-landscape")).toBe(true);
  });

  it("says where an outdated replay stops", () => {
    const short: ReplayTimeline = {
      ...timeline,
      status: "outdated",
      steps: timeline.steps.slice(0, 26),
      marks: timeline.marks.filter((mark) => mark.step < 26),
    };
    show("p1", short);
    key("End");
    expect(query('[data-testid="replay-result"] h2').textContent).toBe("The replay stops here");
    expect(document.body.textContent).toContain(
      "The rules changed after this match. The replay stops here.",
    );
  });
});
