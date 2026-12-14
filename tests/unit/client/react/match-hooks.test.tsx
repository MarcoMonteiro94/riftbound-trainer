// @vitest-environment jsdom
import { act, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import type { PendingDecision, Seat } from "@/lib/sim/engine";
import { createScenarioController, type MatchController } from "@/lib/sim/client";
import {
  MatchProvider,
  useDispatch,
  useLegalIntents,
  useLog,
  useMatchSelector,
  usePendingDecision,
  useUndoRedo,
  useView,
} from "@/lib/sim/client/react";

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

function render(controller: MatchController, children: ReactNode) {
  act(() => root.render(<MatchProvider controller={controller}>{children}</MatchProvider>));
}

const text = (testId: string) =>
  container.querySelector(`[data-testid="${testId}"]`)?.textContent ?? null;

/** The value a probe saw on its last render. */
const last = <T,>(probe: Mock<(value: T) => void>): T => probe.mock.lastCall![0];

/** p1's first legal play of a card from hand in the main-phase scenario. */
function playFromHand(controller: MatchController) {
  const hand: readonly string[] = controller.getState().players.p1.hand;
  const play = controller
    .legalIntents("p1")
    .find((intent) => intent.type === "playCard" && hand.includes(intent.cardId));
  expect(play).toBeDefined();
  return play!;
}

function Seq() {
  const view = useView();
  return <span data-testid="seq">{view.seq}</span>;
}

describe("MatchProvider and hooks", () => {
  it("throws a clear error outside a MatchProvider", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => act(() => root.render(<Seq />))).toThrow(/MatchProvider/);
    spy.mockRestore();
  });

  it("useView re-renders after a dispatch and shows the new seq", () => {
    const controller = createScenarioController("main-phase");
    const probe = vi.fn<(dispatch: ReturnType<typeof useDispatch>) => void>();
    function Dispatcher() {
      probe(useDispatch());
      return null;
    }
    render(
      controller,
      <>
        <Seq />
        <Dispatcher />
      </>,
    );
    const before = controller.getState().seq;
    expect(text("seq")).toBe(String(before));

    const play = playFromHand(controller);
    act(() => {
      expect(last(probe)(play)).toEqual({ ok: true });
    });
    expect(controller.getState().seq).toBeGreaterThan(before);
    expect(text("seq")).toBe(String(controller.getState().seq));
  });

  it("useView is the viewer's projection by default, or the given seat's", () => {
    const controller = createScenarioController("main-phase");
    const probe = vi.fn<(views: [unknown, unknown]) => void>();
    function Probe() {
      probe([useView(), useView("p2")]);
      return null;
    }
    render(controller, <Probe />);
    expect(last(probe)).toEqual([controller.getView("p1"), controller.getView("p2")]);
    expect(last(probe)[0]).toBe(controller.getView("p1"));
  });

  it("useLegalIntents calls legalIntents once per seq, not once per render", () => {
    const controller = createScenarioController("main-phase");
    const spy = vi.spyOn(controller, "legalIntents");
    const seen = vi.fn<(intents: ReturnType<typeof useLegalIntents>) => void>();
    const bumps = vi.fn<(bump: () => void) => void>();
    function Probe() {
      const [, setTick] = useState(0);
      bumps(() => setTick((n) => n + 1));
      seen(useLegalIntents());
      return null;
    }
    // A second subscriber shares the cache.
    function Other() {
      useLegalIntents();
      return null;
    }
    render(
      controller,
      <>
        <Probe />
        <Other />
      </>,
    );
    expect(spy).toHaveBeenCalledTimes(1);
    const first = last(seen);

    act(() => last(bumps)());
    act(() => last(bumps)());
    expect(seen.mock.calls.length).toBeGreaterThanOrEqual(3);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(last(seen)).toBe(first);

    const play = playFromHand(controller);
    spy.mockClear();
    act(() => {
      controller.dispatch(play);
    });
    act(() => last(bumps)());
    expect(spy).toHaveBeenCalledTimes(1);
    expect(last(seen)).not.toBe(first);
    expect(last(seen)).toEqual(controller.legalIntents("p1"));
  });

  it("useLegalIntents is right after an undo and another intent bring back the same seq", () => {
    const controller = createScenarioController("main-phase");
    const seen = vi.fn<(intents: ReturnType<typeof useLegalIntents>) => void>();
    function Probe() {
      seen(useLegalIntents());
      return <Seq />;
    }
    render(controller, <Probe />);
    const plays = controller
      .legalIntents("p1")
      .filter(
        (intent) =>
          intent.type === "playCard" &&
          (controller.getState().players.p1.hand as readonly string[]).includes(intent.cardId),
      );
    const a = plays[0]!;
    const b = plays.find(
      (intent) => intent.type === "playCard" && a.type === "playCard" && intent.cardId !== a.cardId,
    )!;
    expect(b).toBeDefined();
    act(() => {
      controller.dispatch(a);
    });
    const seqAfterA = controller.getState().seq;
    const afterA = last(seen);
    act(() => {
      expect(controller.undo()).toBe(true);
      expect(controller.dispatch(b)).toEqual({ ok: true });
    });
    expect(controller.getState().seq).toBe(seqAfterA);
    expect(last(seen)).not.toBe(afterA);
    expect(last(seen)).toEqual(controller.legalIntents("p1"));
  });

  it("undo through useUndoRedo updates the subscribed components", () => {
    const controller = createScenarioController("main-phase");
    const probe = vi.fn<(undoRedo: ReturnType<typeof useUndoRedo>) => void>();
    function Controls() {
      const undoRedo = useUndoRedo();
      probe(undoRedo);
      return (
        <span data-testid="flags">
          {String(undoRedo.canUndo)}/{String(undoRedo.canRedo)}
        </span>
      );
    }
    function LogLength() {
      return <span data-testid="log">{useLog().length}</span>;
    }
    render(
      controller,
      <>
        <Seq />
        <Controls />
        <LogLength />
      </>,
    );
    const start = controller.getState().seq;
    const baseLog = controller.getLog().length;
    expect(text("flags")).toBe("false/false");

    act(() => {
      controller.dispatch(playFromHand(controller));
    });
    expect(text("seq")).not.toBe(String(start));
    expect(text("flags")).toBe("true/false");
    expect(text("log")).toBe(String(baseLog + 1));

    act(() => {
      expect(last(probe).undo()).toBe(true);
    });
    expect(text("seq")).toBe(String(start));
    expect(text("flags")).toBe("false/true");
    expect(text("log")).toBe(String(baseLog));

    act(() => {
      expect(last(probe).redo()).toBe(true);
    });
    expect(text("seq")).toBe(String(controller.getState().seq));
    expect(text("flags")).toBe("true/false");
    expect(text("log")).toBe(String(baseLog + 1));
  });

  it("useMatchSelector re-renders only when the selected value changes", () => {
    const controller = createScenarioController("main-phase");
    const turnRenders = vi.fn();
    const handRenders = vi.fn();
    function Turn() {
      turnRenders();
      return <span data-testid="turn">{useMatchSelector((view) => view.turn.number)}</span>;
    }
    function Hand() {
      handRenders();
      const size = useMatchSelector((view) => view.players.p1.hand.length);
      return <span data-testid="hand">{size}</span>;
    }
    render(
      controller,
      <>
        <Turn />
        <Hand />
      </>,
    );
    const hand = controller.getView("p1").players.p1.hand.length;
    expect([turnRenders.mock.calls.length, handRenders.mock.calls.length]).toEqual([1, 1]);
    act(() => {
      controller.dispatch(playFromHand(controller));
    });
    expect(text("hand")).toBe(String(hand - 1));
    expect([turnRenders.mock.calls.length, handRenders.mock.calls.length]).toEqual([1, 2]);
  });

  it("usePendingDecision is null with no decision pending", () => {
    const controller = createScenarioController("main-phase");
    const probe = vi.fn<(decision: ReturnType<typeof usePendingDecision>) => void>();
    function Probe() {
      probe(usePendingDecision());
      return null;
    }
    render(controller, <Probe />);
    expect(last(probe)).toBeNull();
  });

  it("usePendingDecision follows the seat's projected decision", () => {
    const controller = createScenarioController("main-phase");
    const decision = {
      id: "d1",
      seat: "p1",
      kind: "chooseTargets",
      options: [],
      params: {},
      resume: {},
    } as unknown as PendingDecision;
    let pending: PendingDecision | null = null;
    const stub: MatchController = {
      ...controller,
      getView: (seat) => {
        const view = controller.getView(seat);
        // A fresh copy per projection, as projectState makes.
        return pending === null ? view : { ...view, pendingDecision: { ...pending } };
      },
    };
    const probe = vi.fn<(decision: PendingDecision | null) => void>();
    function Probe() {
      probe(usePendingDecision());
      return null;
    }
    render(stub, <Probe />);
    expect(last(probe)).toBeNull();
    pending = decision;
    act(() => {
      controller.dispatch(playFromHand(controller));
    });
    expect(last(probe)).toEqual(decision);
    const renders = probe.mock.calls.length;
    act(() => {
      expect(controller.undo()).toBe(true);
    });
    // Same decision id: no re-render although the projection is new.
    expect(probe.mock.calls.length).toBe(renders);
    pending = null;
    act(() => {
      expect(controller.redo()).toBe(true);
    });
    expect(last(probe)).toBeNull();
  });

  it("usePendingDecision reveals the options when the seat switches to the deciding seat", () => {
    const controller = createScenarioController("decision-yes-no");
    const probe = vi.fn<(decision: PendingDecision | null) => void>();
    function SeatProbe() {
      const [seat, setSeat] = useState<Seat>("p2");
      probe(usePendingDecision(seat));
      return <button onClick={() => setSeat("p1")}>switch</button>;
    }
    render(controller, <SeatProbe />);
    expect(last(probe)?.options).toEqual([null, null]);
    act(() => {
      container.querySelector("button")!.click();
    });
    expect(last(probe)?.options).toEqual([true, false]);
  });
});
