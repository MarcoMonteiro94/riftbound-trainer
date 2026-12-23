import { describe, expect, it } from "vitest";
import {
  autoPay,
  autoPlayPreview,
  createMatchController,
  DEFAULT_PRACTICE_DECKS,
  practiceMatchSetup,
  type PracticeMatchSetup,
} from "@/lib/sim/client";
import {
  RECYCLE_1336_CONFIG,
  RECYCLE_1336_DEFS,
} from "@/lib/sim/client/fixtures/recycle-runes-1336";
import {
  cardInstanceId,
  coversPlayCost,
  DEFAULT_RULES,
  hashState,
  projectState,
  replay,
  type CardDefinitionMap,
  type GameConfigInput,
  type GameState,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";

const KEEP_BOTH_AND_START: readonly IntentInput[] = [
  { type: "mulligan", seat: "p1", cardIds: [] },
  { type: "mulligan", seat: "p2", cardIds: [] },
  { type: "startGame", seat: "p1" },
];

function drive(
  controller: ReturnType<typeof createMatchController>,
  intents: readonly IntentInput[],
) {
  for (const intent of intents) {
    const result = controller.dispatch(intent);
    if (!result.ok) throw new Error(`${intent.type}: ${result.error.code} ${result.error.message}`);
  }
}

/** The view p1 sees and whether `id` is still that visible card there. */
function visible(view: GameState, full: GameState, id: string): boolean {
  const card = view.cards[id as keyof typeof view.cards];
  return card !== undefined && card.defId === full.cards[id as keyof typeof full.cards]?.defId;
}

/** Pass every untouched turn until `turn` reaches `until` (or the game stops). */
function passToTurn(
  controller: ReturnType<typeof createMatchController>,
  until: number,
  intents: IntentInput[] = [],
): void {
  for (let step = 0; step < 40; step++) {
    const state = controller.getState();
    if (state.turn.number >= until) return;
    const actor: Seat = state.chain.priority ?? state.turn.turnPlayer!;
    const legal = controller.legalIntents(actor);
    const next =
      legal.find((intent) => intent.type === "passPriority") ??
      legal.find((intent) => intent.type === "passFocus") ??
      legal.find((intent) => intent.type === "endTurn");
    if (!next) return;
    intents.push(next);
    drive(controller, [next]);
  }
}

/** Seed 8 (Annie x Garen): turn 3, Annie - Stubborn in hand with `c0` visible on the board. */
function turnThreeSeed8(): {
  setup: PracticeMatchSetup;
  config: GameConfigInput;
  intents: IntentInput[];
  controller: ReturnType<typeof createMatchController>;
  cardId: string;
} {
  const setup = practiceMatchSetup(8, DEFAULT_PRACTICE_DECKS);
  const config: GameConfigInput = { ...setup.config, firstPlayer: "p1" };
  const intents: IntentInput[] = [...KEEP_BOTH_AND_START];
  const controller = createMatchController({
    config,
    defs: setup.defs,
    rules: setup.rules,
    viewer: "p1",
    initialIntents: intents,
  });
  passToTurn(controller, 3, intents);
  const state = controller.getState();
  const cardId = state.players.p1.hand.find(
    (id) => setup.defs[state.cards[id]!.defId]?.name === "Annie - Stubborn",
  );
  if (!cardId) throw new Error("Annie - Stubborn is not in hand");
  return { setup, config, intents, controller, cardId };
}

describe("#1443: pricing and simulating a play on the projected view", () => {
  it("coversPlayCost does not throw with c0 visible and returns true, or false when the payment is incomplete", () => {
    const { setup, controller, cardId } = turnThreeSeed8();
    const state = controller.getState();
    const view = projectState(state, "p1");
    expect(visible(view, state, "c0"), "c0 is visible in the projected view").toBe(true);
    const def = setup.defs[view.cards[cardId as keyof typeof view.cards]!.defId]!;
    expect(def.powerCost.length).toBeGreaterThan(0);
    const pay = autoPay(view, "p1", { energy: def.energyCost, power: def.powerCost }, setup.defs, {
      cardDomains: def.domains,
      keepFor: view.players.p1.hand.filter((id) => id !== cardId),
    });
    expect(pay).not.toBeNull();
    expect(pay!.some((pick) => pick.ability === "recycle")).toBe(true);
    expect(() =>
      coversPlayCost(view, "p1", cardInstanceId(cardId), pay!, setup.defs, setup.rules),
    ).not.toThrow();
    expect(coversPlayCost(view, "p1", cardInstanceId(cardId), pay!, setup.defs, setup.rules)).toBe(
      true,
    );
    const noPower = pay!.filter((pick) => pick.ability !== "recycle");
    expect(
      coversPlayCost(view, "p1", cardInstanceId(cardId), noPower, setup.defs, setup.rules),
    ).toBe(false);
    const noEnergy = pay!.slice(0, -1);
    expect(
      coversPlayCost(view, "p1", cardInstanceId(cardId), noEnergy, setup.defs, setup.rules),
    ).toBe(false);
  });

  it("coversPlayCost does not throw with c1 visible and a card that recycles two runes", () => {
    const config: GameConfigInput = { ...RECYCLE_1336_CONFIG, seed: 33, firstPlayer: "p1" };
    const controller = createMatchController({
      config,
      defs: RECYCLE_1336_DEFS,
      viewer: "p1",
      initialIntents: KEEP_BOTH_AND_START,
    });
    const state = controller.getState();
    const view = projectState(state, "p1");
    expect(visible(view, state, "c1"), "c1 is visible in the projected view").toBe(true);
    expect(visible(view, state, "c0"), "c0 is hidden from p1").toBe(false);
    const cardId = state.players.p1.hand.find(
      (id) => RECYCLE_1336_DEFS[state.cards[id]!.defId]?.name === "Rune Probe",
    )!;
    const def = RECYCLE_1336_DEFS[view.cards[cardId as keyof typeof view.cards]!.defId]!;
    const pay = autoPay(
      view,
      "p1",
      { energy: def.energyCost, power: def.powerCost },
      RECYCLE_1336_DEFS,
      {
        cardDomains: def.domains,
        keepFor: view.players.p1.hand.filter((id) => id !== cardId),
      },
    )!;
    expect(pay.filter((pick) => pick.ability === "recycle")).toHaveLength(2);
    expect(() =>
      coversPlayCost(view, "p1", cardInstanceId(cardId), pay, RECYCLE_1336_DEFS, DEFAULT_RULES),
    ).not.toThrow();
    expect(
      coversPlayCost(view, "p1", cardInstanceId(cardId), pay, RECYCLE_1336_DEFS, DEFAULT_RULES),
    ).toBe(true);
    expect(
      coversPlayCost(
        view,
        "p1",
        cardInstanceId(cardId),
        pay.slice(0, -1),
        RECYCLE_1336_DEFS,
        DEFAULT_RULES,
      ),
    ).toBe(false);
  });

  it("autoPlayPreview previews a play on the projected view with c0 visible", () => {
    const defs: CardDefinitionMap = {
      ...RECYCLE_1336_DEFS,
      "a-recycle-probe": {
        ...RECYCLE_1336_DEFS["a-recycle-probe"]!,
        effect: {
          kind: "chooseMode" as const,
          count: 1,
          modes: [{ kind: "draw" as const, amount: 1 }],
        },
      },
    };
    const config: GameConfigInput = { ...RECYCLE_1336_CONFIG, seed: 3, firstPlayer: "p1" };
    const controller = createMatchController({
      config,
      defs,
      viewer: "p1",
      initialIntents: KEEP_BOTH_AND_START,
    });
    const state = controller.getState();
    const view = projectState(state, "p1");
    expect(visible(view, state, "c0"), "c0 is visible in the projected view").toBe(true);
    const cardId = state.players.p1.hand.find(
      (id) => defs[state.cards[id]!.defId]?.name === "Rune Probe",
    )!;
    const intent: IntentInput = {
      type: "playCard",
      seat: "p1",
      cardId,
      payWith: [
        { runeId: "c86", ability: "recycle" },
        { runeId: "c87", ability: "recycle" },
      ],
    };
    const full = autoPlayPreview(state, defs, controller.rules, intent);
    const projected = autoPlayPreview(view, defs, controller.rules, intent);
    expect(full).not.toBeNull();
    expect(projected).toEqual(full);
  });

  it("replays the same seed and plays to the same final state", () => {
    const first = turnThreeSeed8();
    const state = first.controller.getState();
    const view = projectState(state, "p1");
    const def = first.setup.defs[state.cards[cardInstanceId(first.cardId)]!.defId]!;
    const payWith = autoPay(
      view,
      "p1",
      { energy: def.energyCost, power: def.powerCost },
      first.setup.defs,
      {
        cardDomains: def.domains,
        keepFor: view.players.p1.hand.filter((id) => id !== first.cardId),
      },
    )!;
    const play: IntentInput = {
      type: "playCard",
      seat: "p1",
      cardId: first.cardId,
      payWith,
    };
    const result = first.controller.dispatch(play);
    expect(result.ok).toBe(true);
    const intents = [...first.intents, play];
    const replayed = replay(first.config, intents, first.setup.defs, first.setup.rules);
    expect(hashState(replayed.state)).toBe(hashState(first.controller.getState()));

    // A second independent run of the same plays reaches the same state.
    const secondSetup = practiceMatchSetup(8, DEFAULT_PRACTICE_DECKS);
    const second = createMatchController({
      config: first.config,
      defs: secondSetup.defs,
      rules: secondSetup.rules,
      viewer: "p1",
      initialIntents: first.intents,
    });
    drive(second, [play]);
    expect(hashState(second.getState())).toBe(hashState(first.controller.getState()));
  });
});
