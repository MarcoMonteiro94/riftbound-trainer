import { describe, expect, it } from "vitest";
import type { GameState, IntentInput, Seat } from "@/lib/sim/engine";
import type { LogEntry } from "@/lib/sim/client/match-controller";
import {
  CUE_IDS,
  CUE_META,
  deriveFocusCues,
  deriveSpotlight,
  type FocusCueSnapshot,
  type SpotlightState,
} from "@/lib/sim/client/online/focus-cues";

interface StateOptions {
  readonly status?: GameState["status"];
  readonly turnPlayer?: Seat;
  readonly turnNumber?: number;
  readonly phase?: GameState["turn"]["phase"];
  readonly priority?: Seat | null;
  readonly chainItems?: readonly { readonly id: string; readonly controller: Seat }[];
  readonly showdown?: { readonly focus: Seat | null; readonly battlefield?: string } | null;
  readonly decision?: { readonly id: string; readonly seat: Seat } | null;
  readonly points?: { readonly p1: number; readonly p2: number };
  readonly victoryScore?: number;
}

function state(options: StateOptions = {}): GameState {
  const turnPlayer = options.turnPlayer ?? "p1";
  return {
    status: options.status ?? { kind: "playing" },
    turn: {
      number: options.turnNumber ?? 3,
      turnPlayer,
      phase: options.phase ?? "main",
    },
    chain: {
      items: options.chainItems ?? [],
      priority: options.priority ?? null,
      passes: [],
    },
    showdown:
      options.showdown === undefined
        ? null
        : options.showdown === null
          ? null
          : {
              focus: options.showdown.focus,
              focusPasses: [],
              battlefield: options.showdown.battlefield ?? "bf1",
            },
    pendingDecision:
      options.decision === undefined
        ? null
        : options.decision === null
          ? null
          : {
              id: options.decision.id,
              seat: options.decision.seat,
              kind: "yesNo",
              options: [],
              params: {},
            },
    players: {
      p1: { points: options.points?.p1 ?? 0 },
      p2: { points: options.points?.p2 ?? 0 },
    },
    victoryScore: options.victoryScore ?? 8,
  } as unknown as GameState;
}

function logEntry(seat: Seat, type: LogEntry["intent"]["type"]): LogEntry {
  return {
    intent: { seat, type },
    events: [],
    seen: { p1: {}, p2: {} },
  } as unknown as LogEntry;
}

function snapshot(
  view: GameState,
  log: readonly LogEntry[] = [],
  rematchVotes?: readonly Seat[],
): FocusCueSnapshot {
  return rematchVotes === undefined ? { view, log } : { view, log, rematchVotes };
}

describe("CUE_META", () => {
  it("lists the eleven cues from the sound plan with haptics patterns", () => {
    expect(CUE_META.map((meta) => meta.id)).toEqual([...CUE_IDS]);
    expect(CUE_IDS).toHaveLength(11);
    for (const meta of CUE_META) {
      expect(meta.label.length).toBeGreaterThan(2);
      expect(meta.description.length).toBeGreaterThan(5);
      expect(meta.haptics.length).toBeGreaterThan(0);
    }
  });
});

describe("deriveFocusCues", () => {
  const context = { seat: "p1" as Seat, opponentName: "Bia" };

  it("stays silent on the first snapshot (baseline) and for spectators", () => {
    const view = state({ turnPlayer: "p1" });
    expect(deriveFocusCues(null, snapshot(view), context)).toBeNull();
    const transition = {
      view: state({
        turnPlayer: "p1",
        priority: "p1",
        chainItems: [{ id: "c1", controller: "p2" }],
      }),
    };
    expect(deriveFocusCues(snapshot(view), snapshot(transition.view), { seat: null })).toBeNull();
  });

  it("fires your-turn only when the turn passes to this seat while playing", () => {
    const p2Turn = state({ turnPlayer: "p2" });
    const p1Turn = state({ turnPlayer: "p1" });
    expect(deriveFocusCues(snapshot(p2Turn), snapshot(p1Turn), context)).toBe("your-turn");
    expect(deriveFocusCues(snapshot(p1Turn), snapshot(p1Turn), context)).toBeNull();
    // Opponent's turn never fires your-turn for this seat.
    expect(deriveFocusCues(snapshot(p1Turn), snapshot(p2Turn), context)).toBeNull();
  });

  it("fires your-priority on the holder transition, not on a new top while Priority stays yours", () => {
    const one = { id: "c1", controller: "p2" as Seat };
    const two = { id: "c2", controller: "p1" as Seat };
    const holderBia = state({ chainItems: [one], priority: "p2" });
    const holderMe = state({ chainItems: [one], priority: "p1" });
    expect(deriveFocusCues(snapshot(holderBia), snapshot(holderMe), context)).toBe("your-priority");
    // A new item while p1 keeps Priority is not another your-priority.
    const newTop = state({ chainItems: [one, two], priority: "p1" });
    expect(deriveFocusCues(snapshot(holderMe), snapshot(newTop), context)).toBeNull();
    // An opponent's play on the chain is opponent-play (grouped, one cue).
    const played = [...[logEntry("p2", "playCard")]];
    expect(
      deriveFocusCues({ view: holderMe, log: [] }, { view: newTop, log: played }, context),
    ).toBe("opponent-play");
  });

  it("fires your-decision once per decision id and precedes priority", () => {
    const open = state({
      decision: { id: "d1", seat: "p1" },
      priority: "p1",
      chainItems: [{ id: "c1", controller: "p2" }],
    });
    const prev = state({ priority: "p2", chainItems: [{ id: "c1", controller: "p2" }] });
    const cue = deriveFocusCues(snapshot(prev), snapshot(open), context);
    expect(cue).toBe("your-decision");
    // Same decision id in the following snapshot does not fire again.
    const stillOpen = state({
      decision: { id: "d1", seat: "p1" },
      priority: "p1",
      chainItems: [{ id: "c1", controller: "p2" }],
    });
    expect(deriveFocusCues(snapshot(open), snapshot(stillOpen), context)).toBeNull();
  });

  it("fires your-focus when Showdown Focus becomes yours and showdown-open for the waiting seat", () => {
    const first = state({ turnPlayer: "p1", showdown: { focus: "p1" } });
    expect(deriveFocusCues(snapshot(state()), snapshot(first), context)).toBe("your-focus");
    // From p2's chair the same opening Showdown is showdown-open.
    const p2 = { seat: "p2" as Seat, opponentName: "Ana" };
    expect(deriveFocusCues(snapshot(state()), snapshot(first), p2)).toBe("showdown-open");
    // Focus passed by this seat to the other: no cue for this seat.
    const passed = state({ turnPlayer: "p1", showdown: { focus: "p2" } });
    expect(deriveFocusCues(snapshot(first), snapshot(passed), context)).toBeNull();
  });

  it("fires chain-resolve when the chain shrinks or a Showdown closes, before opponent-pass", () => {
    // Chain shrinks while the other seat holds the new priority: chain-resolve beats opponent-pass.
    const p2OnTop = state({
      chainItems: [
        { id: "c2", controller: "p2" },
        { id: "c1", controller: "p1" },
      ],
      priority: "p2",
    });
    const oneLeft = state({ chainItems: [{ id: "c1", controller: "p1" }], priority: "p2" });
    expect(
      deriveFocusCues(
        { view: p2OnTop, log: [] },
        { view: oneLeft, log: [logEntry("p2", "passPriority")] },
        context,
      ),
    ).toBe("chain-resolve");
    expect(
      deriveFocusCues(snapshot(firstShowdown()), snapshot(state({ showdown: null })), context),
    ).toBe("chain-resolve");
  });

  it("fires a single opponent-play for a burst of opponent log entries and none for own actions", () => {
    const base = state();
    const burst = [
      logEntry("p2", "playCard"),
      logEntry("p2", "activateAbility"),
      logEntry("p2", "standardMove"),
    ];
    expect(deriveFocusCues({ view: base, log: [] }, { view: base, log: burst }, context)).toBe(
      "opponent-play",
    );
    const own = [logEntry("p1", "playCard"), logEntry("p1", "activateAbility")];
    expect(deriveFocusCues({ view: base, log: [] }, { view: base, log: own }, context)).toBeNull();
  });

  it("fires opponent-pass from the opponent's pass entry", () => {
    const base = state({ priority: "p2", chainItems: [{ id: "c1", controller: "p1" }] });
    const next = state({ priority: "p1", chainItems: [{ id: "c1", controller: "p1" }] });
    // Without log fallback: holder transition to seat is your-priority (higher).
    expect(deriveFocusCues(snapshot(base), snapshot(next), context)).toBe("your-priority");
    const same = state({ chainItems: [] });
    expect(
      deriveFocusCues(
        { view: same, log: [] },
        { view: same, log: [logEntry("p2", "passFocus")] },
        context,
      ),
    ).toBe("opponent-pass");
  });

  it("fires result-win/result-loss once when the match finishes", () => {
    const win: GameState = state({ status: { kind: "finished", winner: "p1", reason: "victory" } });
    const loss: GameState = state({
      status: { kind: "finished", winner: "p2", reason: "victory" },
    });
    expect(deriveFocusCues(snapshot(state()), snapshot(win), context)).toBe("result-win");
    expect(deriveFocusCues(snapshot(state()), snapshot(loss), context)).toBe("result-loss");
    expect(deriveFocusCues(snapshot(win), snapshot(win), context)).toBeNull();
  });

  it("fires rematch once when the opponent votes and this seat has not", () => {
    const finished = state({ status: { kind: "finished", winner: "p1", reason: "victory" } });
    expect(
      deriveFocusCues(snapshot(finished, [], []), snapshot(finished, [], ["p2"]), context),
    ).toBe("rematch");
    // Already voted: no rematch cue for the opponent's vote.
    expect(
      deriveFocusCues(
        snapshot(finished, [], ["p1"]),
        snapshot(finished, [], ["p1", "p2"]),
        context,
      ),
    ).toBeNull();
    // Same vote does not fire again.
    expect(
      deriveFocusCues(snapshot(finished, [], ["p2"]), snapshot(finished, [], ["p2"]), context),
    ).toBeNull();
  });

  it("never fires bot or opponent-action cues when the opponent is the bot", () => {
    const bot = { seat: "p1" as Seat, opponentName: "Bot", opponentIsBot: true };
    const base = state();
    const botPlay = [logEntry("p2", "playCard")];
    expect(deriveFocusCues({ view: base, log: [] }, { view: base, log: botPlay }, bot)).toBeNull();
    expect(
      deriveFocusCues(
        snapshot(state({ turnPlayer: "p2" })),
        snapshot(state({ turnPlayer: "p1" })),
        bot,
      ),
    ).toBe("your-turn");
    const decision = state({ decision: { id: "d1", seat: "p1" } });
    expect(deriveFocusCues(snapshot(base), snapshot(decision), bot)).toBe("your-decision");
  });
});

function firstShowdown(): GameState {
  return state({ showdown: { focus: "p1" } });
}

describe("deriveSpotlight", () => {
  const playing = (options: StateOptions, intents: IntentInput[] = []): SpotlightState =>
    deriveSpotlight({
      seat: "p1",
      view: state(options),
      legalIntents: intents,
      opponentName: "Bia",
      battlefieldName: "Void Gate",
    })!;

  it("maps your turn and the waiting turn to chip, hero, tasks and icon", () => {
    const mine = playing({ turnPlayer: "p1" }, [
      { type: "playCard", seat: "p1", cardId: "c1" },
      { type: "endTurn", seat: "p1" },
    ] as unknown as IntentInput[]);
    expect(mine).toMatchObject({
      status: "turn",
      icon: "turn",
      yours: true,
      waiting: false,
      actor: "p1",
      title: "Your turn",
      heroTitle: "Your Turn",
      sub: "Turn 3 · Your turn · Main phase",
      shortSub: "Turn 3 · Your turn",
      detail: "It's your turn.",
      hint: "Play a card or End Turn.",
      taskYou: "Your turn",
      taskOpponent: "Waiting",
    });
    expect(mine.announcement).toBe("Your Turn. It's your turn. Play a card or End Turn.");

    const waiting = playing({ turnPlayer: "p2" });
    expect(waiting).toMatchObject({
      status: "turn",
      icon: "waiting",
      yours: false,
      waiting: true,
      actor: "p2",
      title: "Waiting for Bia",
      heroTitle: "Waiting for Bia",
      sub: "Turn 3 · Bia's turn · Main phase",
      taskYou: "Waiting",
      taskOpponent: "Taking the turn",
    });
  });

  it("names Priority, Focus and Decision with the chain/showdown sub", () => {
    const priority = playing({ chainItems: [{ id: "c1", controller: "p2" }], priority: "p1" }, [
      { type: "passPriority", seat: "p1" },
    ]);
    expect(priority).toMatchObject({
      status: "priority",
      icon: "priority",
      yours: true,
      title: "Your Priority",
      heroTitle: "You have Priority",
      sub: "Turn 3 · Chain 1",
      taskYou: "Your Priority",
      taskOpponent: "Waiting",
    });

    const focus = playing({ showdown: { focus: "p1", battlefield: "bf1" } }, [
      { type: "passFocus", seat: "p1" },
    ]);
    expect(focus).toMatchObject({
      status: "focus",
      icon: "focus",
      yours: true,
      title: "Your Focus",
      heroTitle: "You have Focus",
      sub: "Turn 3 · Showdown · Void Gate",
      taskYou: "Your Focus",
    });

    const decision = playing({ decision: { id: "d1", seat: "p1" } });
    expect(decision).toMatchObject({
      status: "decision",
      icon: "decision",
      yours: true,
      title: "Your Decision",
      heroTitle: "Your Decision",
      sub: "Turn 3 · Decision",
      detail: "You have a decision to make.",
      hint: "Answer the decision to continue.",
      taskYou: "Your Decision",
      taskOpponent: "Waiting",
    });
    expect(decision.hint).toBe("Answer the decision to continue.");
  });

  it("maps the result to Victory/Defeat and the score", () => {
    const win = playing({
      status: { kind: "finished", winner: "p1", reason: "victory" },
      points: { p1: 8, p2: 5 },
    });
    expect(win).toMatchObject({
      status: "result",
      icon: "victory",
      yours: true,
      outcome: "win",
      title: "Victory",
      heroTitle: "Victory",
      sub: "8 – 5 · First to 8",
      detail: "You won the match.",
      hint: "Rematch or leave when you're ready.",
      taskYou: "Victory",
      taskOpponent: "Defeat",
    });
    const loss = playing({
      status: { kind: "finished", winner: "p2", reason: "concede" },
      points: { p1: 3, p2: 8 },
    });
    expect(loss).toMatchObject({
      status: "result",
      icon: "defeat",
      yours: false,
      title: "Defeat",
      outcome: "loss",
    });
  });

  it("returns null outside a played/finished match (setup)", () => {
    expect(
      deriveSpotlight({
        seat: "p1",
        view: state({ status: { kind: "setup" } }),
        legalIntents: [],
      }),
    ).toBeNull();
  });

  it("uses neutral spectator copy with no You/Your/Opponent", () => {
    const spectator = (options: StateOptions) =>
      deriveSpotlight({
        seat: null,
        view: state(options),
        legalIntents: [],
        battlefieldName: "Void Gate",
      })!;
    const turn = spectator({ turnPlayer: "p1" });
    expect(turn.title).toBe("Player 1's turn");
    expect(turn.taskYou).toBe("Taking the turn");
    expect(turn.taskOpponent).toBe("Waiting");
    expect(turn.announcement).not.toMatch(/\bYou\b|\bYour\b|\bOpponent\b/);

    const priority = spectator({ chainItems: [{ id: "c1", controller: "p2" }], priority: "p2" });
    expect(priority).toMatchObject({
      status: "priority",
      title: "Player 2's Priority",
      actor: "p2",
      taskYou: "Waiting",
      taskOpponent: "Priority",
      sub: "Turn 3 · Chain 1",
    });
    const decision = spectator({ decision: { id: "d1", seat: "p2" } });
    expect(decision).toMatchObject({
      status: "decision",
      title: "Player 2 decides",
      actor: "p2",
      taskYou: "Waiting",
      taskOpponent: "Decision",
    });
    const focus = spectator({ showdown: { focus: "p1" } });
    expect(focus).toMatchObject({ status: "focus", title: "Player 1's Focus", actor: "p1" });
    const result = spectator({
      status: { kind: "finished", winner: "p2", reason: "victory" },
      points: { p1: 4, p2: 8 },
    });
    expect(result.title).toBe("Match over");
    expect(result.detail).toBe("Player 2 wins.");
    for (const stateView of [turn, priority, decision, focus, result]) {
      expect(`${stateView.title} ${stateView.detail} ${stateView.hint ?? ""}`).not.toMatch(
        /\bYou\b|\bYour\b|\bOpponent\b/,
      );
      expect(stateView.yours).toBe(false);
    }
  });
});
