import { describe, expect, it } from "vitest";
import {
  hashState,
  replay,
  type CardDefinition,
  type CardDefinitionMap,
  type GameConfigInput,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import { BASIC_RUNE_ABILITIES } from "@/lib/sim/scripts/cards";
import {
  AUTO_RESOLVE_HOLD_MS,
  createAutoResolvePacer,
  createMatchController,
  SCENARIOS,
  type AutoResolvePacer,
  type MatchController,
} from "@/lib/sim/client";
import type { CardInstanceId } from "@/lib/sim/engine";

/** Auto resolve de toda a Chain do viewer (#1285), com pacer e regras de resposta. */

function card(
  id: string,
  type: CardDefinition["type"],
  domains: readonly CardDefinition["domains"][number][],
  energyCost = 0,
  powerCost: readonly CardDefinition["powerCost"][number][] = [],
  extra: Partial<CardDefinition> = {},
): CardDefinition {
  return { id, name: id, type, domains, energyCost, powerCost, tags: [], ...extra };
}

const rune = (id: string, domain: "fury" | "mind") =>
  card(id, "rune", [domain], 0, [], { abilities: BASIC_RUNE_ABILITIES });

const DEFS: CardDefinitionMap = Object.fromEntries(
  [
    card("a-legend", "legend", ["fury"]),
    card("a-champion", "unit", ["fury"], 0, [], { might: 1 }),
    card("b-legend", "legend", ["mind"]),
    card("b-champion", "unit", ["mind"], 0, [], { might: 1 }),
    rune("rune-fury", "fury"),
    rune("rune-mind", "mind"),
    card("bf-1", "battlefield", []),
    card("bf-2", "battlefield", []),
    card("bf-3", "battlefield", []),
    card("p1-unit", "unit", ["fury"], 0, [], { might: 1 }),
    card("p2-unit", "unit", ["mind"], 0, [], { might: 1 }),
    card("p2-spell", "spell", ["mind"], 0, [], {
      timing: "action",
      effect: { kind: "draw", amount: 1 },
    }),
    card("p1-reaction", "spell", ["fury"], 0, [], {
      timing: "reaction",
      effect: { kind: "draw", amount: 1 },
    }),
    card("p1-spell", "spell", ["fury"], 0, [], {
      timing: "action",
      effect: { kind: "draw", amount: 1 },
    }),
    card("trigger-unit", "unit", ["fury"], 0, [], {
      might: 1,
      abilities: [
        {
          id: "onSpell",
          kind: "triggered",
          trigger: { event: "cardPlayed", filter: { type: "spell", controller: "friendly" } },
          effect: { kind: "giveMight", target: "self", amount: 1, duration: "thisTurn" },
        },
      ],
    }),
    card("ability-unit", "unit", ["fury"], 0, [], {
      might: 1,
      abilities: [
        {
          id: "draw",
          kind: "activated",
          keywords: [{ id: "reaction" }],
          cost: {},
          effect: { kind: "draw", amount: 1 },
        },
      ],
    }),
    card("add-gear", "gear", ["fury"], 0, [], {
      abilities: [
        {
          id: "add",
          kind: "activated",
          keywords: [{ id: "reaction" }],
          cost: {},
          effect: { kind: "add", energy: 1 },
        },
      ],
    }),
  ].map((def) => [def.id, def]),
);

function configFor(p1Main: readonly string[], p2Main: readonly string[]): GameConfigInput {
  return {
    seed: 3,
    mode: "duel",
    firstPlayer: "p1",
    setup: "auto",
    players: {
      p1: {
        legend: "a-legend",
        champion: "a-champion",
        mainDeck: [...p1Main],
        runeDeck: Array.from({ length: 12 }, () => "rune-fury"),
        battlefields: ["bf-1", "bf-2", "bf-3"],
      },
      p2: {
        legend: "b-legend",
        champion: "b-champion",
        mainDeck: [...p2Main],
        runeDeck: Array.from({ length: 12 }, () => "rune-mind"),
        battlefields: ["bf-1", "bf-2", "bf-3"],
      },
    },
  };
}

function controllerFor(
  p1Main: readonly string[],
  p2Main: readonly string[],
  autoResolveTriggers = false,
): MatchController {
  return createMatchController({
    config: configFor(p1Main, p2Main),
    defs: DEFS,
    viewer: "p1",
    autoResolveTriggers,
  });
}

const six = (id: string) => Array.from({ length: 6 }, () => id);
const mix = (a: string, b: string) => [...Array(3).fill(a), ...Array(3).fill(b)] as string[];

function dispatch(controller: MatchController, intent: IntentInput): void {
  const result = controller.dispatch(intent);
  expect(result, JSON.stringify(intent)).toEqual({ ok: true });
}

function defIdOf(controller: MatchController, cardId: string): string | undefined {
  return controller.getState().cards[cardId as CardInstanceId]?.defId;
}

function playCardOf(controller: MatchController, seat: Seat, defId: string): IntentInput {
  const intent = controller
    .legalIntents(seat)
    .find((i) => i.type === "playCard" && defIdOf(controller, i.cardId) === defId);
  expect(intent, `play ${defId} as ${seat}`).toBeDefined();
  return intent!;
}

function reachMain(controller: MatchController, seat: Seat): void {
  for (let guard = 0; guard < 100; guard += 1) {
    const state = controller.getState();
    if (state.turn.phase === "main" && state.turn.turnPlayer === seat) return;
    let progressed = false;
    for (const candidate of ["p1", "p2"] as const) {
      const legal = controller.legalIntents(candidate).filter((i) => i.type !== "concede");
      const intent =
        legal.find((i) => i.type === "mulligan") ??
        legal.find((i) => i.type === "startGame") ??
        legal.find((i) => i.type === "endTurn") ??
        legal.find((i) => i.type === "passPriority") ??
        legal[0];
      if (intent && controller.dispatch(intent).ok) {
        progressed = true;
        break;
      }
    }
    if (!progressed) throw new Error(`stuck before ${seat} main`);
  }
  throw new Error(`never reached ${seat} main`);
}

/** Play a card with auto off and pass Priority until the chain is empty. */
function playAndResolve(controller: MatchController, seat: Seat, defId: string): void {
  dispatch(controller, playCardOf(controller, seat, defId));
  for (let guard = 0; guard < 8 && controller.getState().chain.items.length > 0; guard += 1) {
    const priority = controller.getState().chain.priority;
    if (priority === null) throw new Error("no Priority while resolving");
    dispatch(controller, { type: "passPriority", seat: priority });
  }
  expect(controller.getState().chain.items).toHaveLength(0);
}

function manualPacer(): {
  readonly pacer: AutoResolvePacer;
  readonly pending: () => number;
  readonly releaseNext: () => void;
  readonly schedules: () => number;
  readonly holds: () => (number | undefined)[];
} {
  const queue: { run: () => void; cancelled: boolean; holdMs: number | undefined }[] = [];
  let schedules = 0;
  return {
    pacer: {
      schedule(run, holdMs) {
        schedules += 1;
        const item = { run, cancelled: false, holdMs };
        queue.push(item);
        return () => {
          item.cancelled = true;
        };
      },
    },
    pending: () => queue.filter((item) => !item.cancelled).length,
    releaseNext() {
      const item = queue.find((entry) => !entry.cancelled);
      if (!item) throw new Error("nothing scheduled");
      item.cancelled = true;
      item.run();
    },
    schedules: () => schedules,
    holds: () => queue.filter((item) => !item.cancelled).map((item) => item.holdMs),
  };
}

function fakeTimers() {
  let nextId = 1;
  const timers = new Map<number, { fn: () => void; ms: number }>();
  return {
    setTimer: (fn: () => void, ms: number) => {
      const id = nextId++;
      timers.set(id, { fn, ms });
      return id;
    },
    clearTimer: (handle: unknown) => {
      timers.delete(handle as number);
    },
    delays: () => [...timers.values()].map((timer) => timer.ms),
    fireAll: () => {
      for (const [id, timer] of [...timers]) {
        timers.delete(id);
        timer.fn();
      }
    },
    count: () => timers.size,
  };
}

const lastLog = (controller: MatchController) => controller.getLog().at(-1)!;

describe("Auto resolve rules (#1285)", () => {
  it("passes for your own spell, then for the trigger its resolution creates (420.4.a)", () => {
    const c = controllerFor(mix("trigger-unit", "p1-spell"), six("p2-unit"));
    reachMain(c, "p1");
    playAndResolve(c, "p1", "trigger-unit");
    c.setAutoResolveTriggers(true);

    dispatch(c, playCardOf(c, "p1", "p1-spell"));
    let { chain } = c.getState();
    // 420.4.a: the spell alone is on the Chain; its trigger waits for the resolution.
    expect(chain.items).toHaveLength(1);
    expect(chain.items[0]).toMatchObject({ kind: "card", controller: "p1" });
    expect(chain.priority).toBe("p2");
    expect(chain.passes).toEqual(["p1"]);
    expect(lastLog(c)).toMatchObject({ intent: { type: "passPriority", seat: "p1" } });
    expect(c.exportHistory().auto?.at(-1)).toBe(c.exportHistory().intents.length - 1);

    // p2 passes: the spell resolves, the trigger goes on the Chain and p1 passes it alone.
    dispatch(c, { type: "passPriority", seat: "p2" });
    ({ chain } = c.getState());
    expect(chain.items).toHaveLength(1);
    expect(chain.items[0]).toMatchObject({
      kind: "ability",
      origin: "triggered",
      controller: "p1",
    });
    expect(chain.priority).toBe("p2");
    expect(chain.passes).toEqual(["p1"]);
    expect(c.getLog().at(-2)).toMatchObject({ intent: { type: "passPriority", seat: "p2" } });
    expect(lastLog(c)).toMatchObject({ intent: { type: "passPriority", seat: "p1" } });

    dispatch(c, { type: "passPriority", seat: "p2" });
    expect(c.getState().chain.items).toHaveLength(0);
    expect(c.exportHistory().auto).toHaveLength(2);
  });

  it("passes for your own activated ability on top of a multi-item chain", () => {
    const c = controllerFor(mix("ability-unit", "p1-spell"), six("p2-unit"));
    reachMain(c, "p1");
    playAndResolve(c, "p1", "ability-unit");
    dispatch(c, playCardOf(c, "p1", "p1-spell"));
    const ability = c
      .legalIntents("p1")
      .find((i) => i.type === "activateAbility" && defIdOf(c, i.sourceId) === "ability-unit");
    expect(ability).toBeDefined();
    dispatch(c, ability!);
    expect(c.getState().chain.items).toHaveLength(2);
    expect(c.getState().chain.items.at(-1)).toMatchObject({ kind: "ability", controller: "p1" });
    expect(c.getState().chain.priority).toBe("p1");

    c.setAutoResolveTriggers(true);
    const { chain } = c.getState();
    expect(chain.items).toHaveLength(2);
    expect(chain.priority).toBe("p2");
    expect(chain.passes).toEqual(["p1"]);
  });

  it("passes for the opponent's top item when you have no legal response (rune Add is not one)", () => {
    const c = controllerFor(six("p1-unit"), six("p2-spell"), true);
    reachMain(c, "p2");
    dispatch(c, playCardOf(c, "p2", "p2-spell"));
    expect(c.getState().chain.items.at(-1)).toMatchObject({ controller: "p2" });
    const manual = manualPacer();
    c.setAutoResolvePacer(manual.pacer);

    dispatch(c, { type: "passPriority", seat: "p2" });
    // O p2 passou a Priority: o p1 tem runa pronta para adicionar Energy, mas não tem resposta.
    expect(manual.pending()).toBe(1);
    const legal = c.legalIntents("p1");
    expect(legal.some((i) => i.type === "activateRune")).toBe(true);
    expect(legal.some((i) => i.type === "playCard" || i.type === "activateAbility")).toBe(false);
    expect(c.getState().chain.passes).toEqual(["p2"]);

    manual.releaseNext();
    expect(c.getState().chain.items).toHaveLength(0);
    expect(lastLog(c)).toMatchObject({ intent: { type: "passPriority", seat: "p1" } });
    expect(c.exportHistory().auto?.at(-1)).toBe(c.exportHistory().intents.length - 1);
  });

  it("waits when the opponent's top item has a legal Reaction in hand", () => {
    const c = controllerFor(six("p1-reaction"), six("p2-spell"), true);
    reachMain(c, "p2");
    dispatch(c, playCardOf(c, "p2", "p2-spell"));
    dispatch(c, { type: "passPriority", seat: "p2" });
    const { chain } = c.getState();
    expect(chain.items).toHaveLength(1);
    expect(chain.priority).toBe("p1");
    expect(chain.passes).toEqual(["p2"]);
    expect(c.legalIntents("p1").some((i) => i.type === "playCard")).toBe(true);
    expect(lastLog(c)).toMatchObject({ intent: { type: "passPriority", seat: "p2" } });
  });

  it("waits when the opponent's top item has a legal activated ability", () => {
    const c = controllerFor(mix("ability-unit", "p1-unit"), six("p2-spell"));
    reachMain(c, "p1");
    playAndResolve(c, "p1", "ability-unit");
    c.setAutoResolveTriggers(true);
    dispatch(c, { type: "endTurn", seat: "p1" });
    expect(c.getState().turn).toMatchObject({ turnPlayer: "p2", phase: "main" });
    dispatch(c, playCardOf(c, "p2", "p2-spell"));
    dispatch(c, { type: "passPriority", seat: "p2" });
    const legal = c.legalIntents("p1");
    expect(legal.some((i) => i.type === "activateAbility")).toBe(true);
    const { chain } = c.getState();
    expect(chain.priority).toBe("p1");
    expect(chain.passes).toEqual(["p2"]);
  });

  it("does not count an Add-only activated ability as a response", () => {
    const c = controllerFor(mix("add-gear", "p1-unit"), six("p2-spell"));
    reachMain(c, "p1");
    playAndResolve(c, "p1", "add-gear");
    c.setAutoResolveTriggers(true);
    dispatch(c, { type: "endTurn", seat: "p1" });
    dispatch(c, playCardOf(c, "p2", "p2-spell"));
    dispatch(c, { type: "passPriority", seat: "p2" });
    const { chain } = c.getState();
    expect(chain.items).toHaveLength(0);
    expect(chain.passes).toEqual([]);
    expect(lastLog(c)).toMatchObject({ intent: { type: "passPriority", seat: "p1" } });
    expect(c.exportHistory().auto?.at(-1)).toBe(c.exportHistory().intents.length - 1);
  });

  it("waits on a pending decision, then resumes the automatic passes", () => {
    const scenario = SCENARIOS["abandoned-hall"];
    const c = createMatchController({
      config: scenario.config,
      defs: scenario.defs,
      viewer: scenario.viewer,
      initialIntents: scenario.intents,
      autoResolveTriggers: true,
    });
    expect(c.getState().pendingDecision?.kind).toBe("yesNo");
    const logBefore = c.getLog().length;
    c.setAutoResolveTriggers(true);
    expect(c.getLog()).toHaveLength(logBefore);
    expect(c.getState().pendingDecision?.kind).toBe("yesNo");

    const yes = c.legalIntents("p1").find((i) => i.type === "decide" && i.answer === true);
    expect(yes).toBeDefined();
    dispatch(c, yes!);
    expect(c.getState().pendingDecision).toBeNull();
    const { chain } = c.getState();
    expect(chain.items.length).toBeGreaterThan(0);
    expect(chain.priority).toBe("p2");
    expect(chain.passes).toEqual(["p1"]);
    expect(lastLog(c)).toMatchObject({ intent: { type: "passPriority", seat: "p1" } });
  });

  it("never passes Focus automatically", () => {
    const scenario = SCENARIOS["showdown"];
    const c = createMatchController({
      config: scenario.config,
      defs: scenario.defs,
      viewer: scenario.viewer,
      initialIntents: scenario.intents,
      autoResolveTriggers: true,
    });
    const pacer = manualPacer();
    c.setAutoResolvePacer(pacer.pacer);
    const logBefore = c.getLog().length;
    const other = c
      .legalIntents("p1")
      .find((i) => i.type === "activateRune" || i.type === "activateAbility");
    if (other) dispatch(c, other);
    expect(pacer.pending()).toBe(0);
    expect(c.getState().showdown?.focus).toBe("p1");
    expect(c.legalIntents("p1").some((i) => i.type === "passFocus")).toBe(true);
    expect(
      c
        .getLog()
        .slice(logBefore)
        .some((entry) => entry.intent.type === "passFocus"),
    ).toBe(false);
  });

  it("never ends the turn automatically", () => {
    const scenario = SCENARIOS["main-phase"];
    const c = createMatchController({
      config: scenario.config,
      defs: scenario.defs,
      viewer: scenario.viewer,
      initialIntents: scenario.intents,
      autoResolveTriggers: true,
    });
    const pacer = manualPacer();
    c.setAutoResolvePacer(pacer.pacer);
    const logBefore = c.getLog().length;
    const rune = c.legalIntents("p1").find((i) => i.type === "activateRune");
    expect(rune).toBeDefined();
    dispatch(c, rune!);
    expect(pacer.pending()).toBe(0);
    expect(c.getState().turn).toMatchObject({ turnPlayer: "p1", phase: "main" });
    expect(c.legalIntents("p1").some((i) => i.type === "endTurn")).toBe(true);
    expect(
      c
        .getLog()
        .slice(logBefore)
        .some((entry) => entry.intent.type === "endTurn"),
    ).toBe(false);
  });

  it("off: nothing is automatic, neither your spell nor the opponent's unanswered item", () => {
    const own = controllerFor(mix("trigger-unit", "p1-spell"), six("p2-unit"));
    reachMain(own, "p1");
    playAndResolve(own, "p1", "trigger-unit");
    dispatch(own, playCardOf(own, "p1", "p1-spell"));
    // 420.4.a: only the spell is on the Chain until it resolves.
    expect(own.getState().chain.items).toHaveLength(1);
    expect(own.getState().chain.items[0]).toMatchObject({ kind: "card", controller: "p1" });
    expect(own.getState().chain.priority).toBe("p1");
    expect(own.getState().chain.passes).toEqual([]);
    expect(own.exportHistory().auto).toEqual([]);

    const opponent = controllerFor(six("p1-unit"), six("p2-spell"));
    reachMain(opponent, "p2");
    dispatch(opponent, playCardOf(opponent, "p2", "p2-spell"));
    dispatch(opponent, { type: "passPriority", seat: "p2" });
    expect(opponent.getState().chain.priority).toBe("p1");
    expect(opponent.getState().chain.passes).toEqual(["p2"]);
    expect(opponent.exportHistory().auto).toEqual([]);
  });
});

describe("Auto resolve log, undo and resume (#1285, #1139)", () => {
  function playSpellWithTrigger(auto: boolean) {
    const c = controllerFor(mix("trigger-unit", "p1-spell"), six("p2-unit"), false);
    reachMain(c, "p1");
    playAndResolve(c, "p1", "trigger-unit");
    if (auto) c.setAutoResolveTriggers(true);
    dispatch(c, playCardOf(c, "p1", "p1-spell"));
    return c;
  }

  it("records each automatic pass as auto: true and replays deterministically", () => {
    const c = playSpellWithTrigger(true);
    dispatch(c, { type: "passPriority", seat: "p2" });
    const saved = c.exportHistory();
    expect(saved.auto).toHaveLength(2);
    for (const index of saved.auto!) {
      expect(saved.intents[index]).toMatchObject({ type: "passPriority", seat: "p1" });
      expect(c.getLog()[index]?.intent).toMatchObject({ type: "passPriority", seat: "p1" });
    }
    const replayed = replay(
      configFor(mix("trigger-unit", "p1-spell"), six("p2-unit")),
      saved.intents,
      DEFS,
    );
    expect(hashState(replayed.state)).toBe(hashState(c.getState()));

    const again = playSpellWithTrigger(true);
    dispatch(again, { type: "passPriority", seat: "p2" });
    expect(hashState(again.getState())).toBe(hashState(c.getState()));
    expect(again.getLog().map((entry) => entry.intent)).toEqual(
      c.getLog().map((entry) => entry.intent),
    );
  });

  it("one Undo goes back to your play, not to an automatic pass, also after a reload", () => {
    const c = playSpellWithTrigger(true);
    const played = c.exportHistory().intents.findLast((intent) => intent.type === "playCard")!;
    expect(played).toMatchObject({ type: "playCard", seat: "p1" });
    const playedCard = (played as Extract<IntentInput, { type: "playCard" }>)
      .cardId as CardInstanceId;
    dispatch(c, { type: "passPriority", seat: "p2" });
    const stateBeforeUndo = c.getState();
    const saved = c.exportHistory();
    expect(saved.auto).toHaveLength(2);

    expect(c.undo()).toBe(true);
    expect(c.getState().chain.items).toHaveLength(0);
    expect(c.getState().players.p1.hand).toContain(playedCard);
    // O gatilho da unidade continua no Base: o Undo voltou só a jogada do feitiço.
    expect(c.getState().players.p1.base.some((id) => defIdOf(c, id) === "trigger-unit")).toBe(true);
    expect(hashState(c.getState())).not.toBe(hashState(stateBeforeUndo));

    const resumed = createMatchController({
      config: configFor(mix("trigger-unit", "p1-spell"), six("p2-unit")),
      defs: DEFS,
      viewer: "p1",
      autoResolveTriggers: true,
      resume: saved,
    });
    expect(hashState(resumed.getState())).toBe(hashState(stateBeforeUndo));
    expect(resumed.getHistory().position).toBe(c.getHistory().position + 1);
    expect(resumed.undo()).toBe(true);
    expect(resumed.getState().players.p1.hand).toContain(playedCard);
    expect(resumed.getState().chain.items).toHaveLength(0);
    expect(hashState(resumed.getState())).toBe(hashState(c.getState()));
  });
});

describe("Auto resolve pacing and Skip animation (#1285)", () => {
  function chainStack() {
    const scenario = SCENARIOS["chain-stack"];
    return createMatchController({
      config: scenario.config,
      defs: scenario.defs,
      viewer: scenario.viewer,
      initialIntents: scenario.intents,
    });
  }

  it("schedules one automatic pass at a time and commits each one separately", () => {
    const c = chainStack();
    const logBefore = c.getLog().length;
    const manual = manualPacer();
    c.setAutoResolvePacer(manual.pacer);
    c.setAutoResolveTriggers(true);
    expect(c.getLog()).toHaveLength(logBefore);
    expect(c.getState().chain.priority).toBe("p1");
    expect(manual.pending()).toBe(1);

    manual.releaseNext();
    expect(c.getState().chain.items).toHaveLength(3);
    expect(c.getState().chain.priority).toBe("p2");
    expect(c.getState().chain.passes).toEqual(["p1"]);
    expect(c.getLog()).toHaveLength(logBefore + 1);
    expect(c.exportHistory().auto).toEqual([0]);
    expect(manual.pending()).toBe(0);

    dispatch(c, { type: "passPriority", seat: "p2" });
    expect(c.getState().chain.items).toHaveLength(2);
    expect(c.getState().chain.priority).toBe("p1");
    expect(manual.pending()).toBe(1);
    expect(manual.schedules()).toBe(2);
    expect(c.exportHistory().auto).toEqual([0]);

    manual.releaseNext();
    expect(c.getState().chain.priority).toBe("p2");
    expect(c.getState().chain.passes).toEqual(["p1"]);
    expect(c.exportHistory().auto).toEqual([0, 2]);
  });

  it("drops a scheduled pass on undo, on toggling off and on dispose", () => {
    const off = chainStack();
    const manualOff = manualPacer();
    off.setAutoResolvePacer(manualOff.pacer);
    off.setAutoResolveTriggers(true);
    expect(manualOff.pending()).toBe(1);
    off.setAutoResolveTriggers(false);
    expect(manualOff.pending()).toBe(0);
    expect(off.getState().chain.priority).toBe("p1");

    const dispose = chainStack();
    const manualDispose = manualPacer();
    dispose.setAutoResolvePacer(manualDispose.pacer);
    dispose.setAutoResolveTriggers(true);
    expect(manualDispose.pending()).toBe(1);
    dispose.setAutoResolvePacer(null);
    expect(manualDispose.pending()).toBe(0);
  });

  it("paces at 350ms by default and Skip animation releases it immediately or at 0ms", () => {
    const timers = fakeTimers();
    let skip = false;
    const pacer = createAutoResolvePacer({
      skip: () => skip,
      setTimer: timers.setTimer,
      clearTimer: timers.clearTimer,
    });
    const c = chainStack();
    const logBefore = c.getLog().length;
    c.setAutoResolvePacer(pacer);
    c.setAutoResolveTriggers(true);
    expect(timers.delays()).toEqual([350]);
    expect(c.getLog()).toHaveLength(logBefore);

    skip = true;
    pacer.flush();
    expect(c.getLog()).toHaveLength(logBefore + 1);
    expect(c.getState().chain.priority).toBe("p2");

    dispatch(c, { type: "passPriority", seat: "p2" });
    expect(timers.delays()).toEqual([0]);
    expect(c.getState().chain.priority).toBe("p1");
    timers.fireAll();
    expect(c.getState().chain.priority).toBe("p2");
    expect(c.exportHistory().auto).toHaveLength(2);
  });
});

describe("Auto resolve Hold (#1296)", () => {
  /** p1 casts a spell that triggers its own unit: two own items, with the timer of the top one. */
  function twoOwnItems(mode: "on" | "hold" = "hold") {
    const c = controllerFor(mix("trigger-unit", "p1-spell"), six("p2-unit"));
    reachMain(c, "p1");
    playAndResolve(c, "p1", "trigger-unit");
    const manual = manualPacer();
    c.setAutoResolvePacer(manual.pacer);
    c.setAutoResolveMode(mode);
    dispatch(c, playCardOf(c, "p1", "p1-spell"));
    return { c, manual };
  }
  const topId = (c: MatchController) => c.getState().chain.items.at(-1)?.id;
  const passes = (c: MatchController) => c.exportHistory().auto?.length ?? 0;

  it("gives your top item a 2 second timer, one at a time, then passes like On", () => {
    const { c, manual } = twoOwnItems();
    expect(manual.holds()).toEqual([AUTO_RESOLVE_HOLD_MS]);
    expect(AUTO_RESOLVE_HOLD_MS).toBe(2000);
    expect(c.getAutoPass()).toMatchObject({
      itemId: topId(c),
      kind: "hold",
      delayMs: 2000,
      paused: false,
    });
    manual.releaseNext();
    expect(c.getAutoPass()).toBeNull();
    expect(lastLog(c)).toMatchObject({ intent: { type: "passPriority", seat: "p1" } });
    expect(passes(c)).toBe(1);
  });

  it("On reports a resolving pass that cannot be held", () => {
    const { c, manual } = twoOwnItems("on");
    expect(manual.holds()).toEqual([undefined]);
    expect(c.getAutoPass()).toMatchObject({ kind: "resolving" });
    expect(c.holdAutoResolve()).toBe(false);
    expect(manual.pending()).toBe(1);
  });

  it("Hold stops that item only; Resolve passes it and the next item gets its own timer", () => {
    const { c, manual } = twoOwnItems();
    const held = topId(c);
    expect(c.holdAutoResolve()).toBe(true);
    expect(manual.pending()).toBe(0);
    expect(c.getAutoPass()).toBeNull();
    expect(passes(c)).toBe(0);
    // A second H does nothing.
    expect(c.holdAutoResolve()).toBe(false);

    dispatch(c, { type: "passPriority", seat: "p1" });
    dispatch(c, { type: "passPriority", seat: "p2" });
    expect(topId(c)).not.toBe(held);
    expect(manual.holds()).toEqual([AUTO_RESOLVE_HOLD_MS]);
    expect(c.getAutoPass()).toMatchObject({ itemId: topId(c), kind: "hold" });
  });

  it("a new item entering during the countdown restarts it for the new item", () => {
    const c = controllerFor(mix("ability-unit", "p1-spell"), six("p2-unit"));
    reachMain(c, "p1");
    playAndResolve(c, "p1", "ability-unit");
    const manual = manualPacer();
    c.setAutoResolvePacer(manual.pacer);
    c.setAutoResolveMode("hold");
    dispatch(c, playCardOf(c, "p1", "p1-spell"));
    const first = c.getAutoPass()!;
    const ability = c
      .legalIntents("p1")
      .find((i) => i.type === "activateAbility" && defIdOf(c, i.sourceId) === "ability-unit");
    dispatch(c, ability!);
    expect(manual.pending()).toBe(1);
    const second = c.getAutoPass()!;
    expect(second.itemId).toBe(topId(c));
    expect(second.itemId).not.toBe(first.itemId);
    expect(second.cycle).toBeGreaterThan(first.cycle);
  });

  it("pausing stops the timer and resuming starts it again from zero", () => {
    const { c, manual } = twoOwnItems();
    const before = c.getAutoPass()!;
    c.setAutoResolvePaused(true);
    expect(manual.pending()).toBe(0);
    expect(c.getAutoPass()).toMatchObject({ itemId: before.itemId, paused: true });
    c.setAutoResolvePaused(false);
    expect(manual.holds()).toEqual([AUTO_RESOLVE_HOLD_MS]);
    expect(c.getAutoPass()).toMatchObject({ itemId: before.itemId, paused: false });
    expect(c.getAutoPass()!.cycle).toBeGreaterThan(before.cycle);
    expect(passes(c)).toBe(0);
  });

  it("Hold works while paused", () => {
    const { c, manual } = twoOwnItems();
    c.setAutoResolvePaused(true);
    expect(c.holdAutoResolve()).toBe(true);
    c.setAutoResolvePaused(false);
    expect(manual.pending()).toBe(0);
  });

  it("an item that becomes passable while paused waits for the resume", () => {
    const c = controllerFor(six("p1-unit"), six("p2-spell"), true);
    reachMain(c, "p2");
    const manual = manualPacer();
    c.setAutoResolvePacer(manual.pacer);
    dispatch(c, playCardOf(c, "p2", "p2-spell"));
    c.setAutoResolvePaused(true);
    dispatch(c, { type: "passPriority", seat: "p2" });
    expect(manual.pending()).toBe(0);
    c.setAutoResolvePaused(false);
    expect(manual.pending()).toBe(1);
  });

  it("Undo during the countdown cancels it, and resuming does not pass after the Undo", () => {
    const { c, manual } = twoOwnItems();
    c.setAutoResolvePaused(true);
    expect(c.undo()).toBe(true);
    c.setAutoResolvePaused(false);
    expect(manual.pending()).toBe(0);
    expect(c.getAutoPass()).toBeNull();
    // Playing again gives the item a fresh countdown.
    dispatch(c, playCardOf(c, "p1", "p1-spell"));
    expect(manual.pending()).toBe(1);
  });

  it("an opponent's item keeps the #1285 pace and never gets a Hold", () => {
    const c = controllerFor(six("p1-unit"), six("p2-spell"));
    reachMain(c, "p2");
    const manual = manualPacer();
    c.setAutoResolvePacer(manual.pacer);
    c.setAutoResolveMode("hold");
    dispatch(c, playCardOf(c, "p2", "p2-spell"));
    dispatch(c, { type: "passPriority", seat: "p2" });
    expect(manual.holds()).toEqual([undefined]);
    expect(c.getAutoPass()).toMatchObject({ kind: "resolving" });
  });

  it("an open play bar stops the Hold timer, which starts over when it closes", () => {
    const { c, manual } = twoOwnItems();
    const before = c.getAutoPass()!;
    c.setAutoResolveResponding(true);
    expect(manual.pending()).toBe(0);
    expect(c.getAutoPass()).toMatchObject({ itemId: before.itemId, paused: true });
    c.setAutoResolveResponding(false);
    expect(manual.holds()).toEqual([AUTO_RESOLVE_HOLD_MS]);
    expect(c.getAutoPass()!.cycle).toBeGreaterThan(before.cycle);
    expect(passes(c)).toBe(0);
  });

  it("On does not pause for an open play bar", () => {
    const { c, manual } = twoOwnItems("on");
    c.setAutoResolveResponding(true);
    expect(manual.pending()).toBe(1);
    expect(c.getAutoPass()).toMatchObject({ kind: "resolving", paused: false });
  });

  it("a modal closing over an open play bar keeps the Hold timer stopped", () => {
    const { c, manual } = twoOwnItems();
    c.setAutoResolveResponding(true);
    c.setAutoResolvePaused(true);
    c.setAutoResolvePaused(false);
    expect(manual.pending()).toBe(0);
    c.setAutoResolveResponding(false);
    expect(manual.pending()).toBe(1);
  });

  it("Off cancels the timer; disposing the pacer leaves none behind", () => {
    const { c, manual } = twoOwnItems();
    c.setAutoResolveMode("off");
    expect(manual.pending()).toBe(0);
    expect(c.getAutoPass()).toBeNull();
    c.setAutoResolveMode("hold");
    expect(manual.pending()).toBe(1);
    c.setAutoResolvePacer(null);
    expect(manual.pending()).toBe(0);
    expect(c.getAutoPass()).toBeNull();
  });
});
