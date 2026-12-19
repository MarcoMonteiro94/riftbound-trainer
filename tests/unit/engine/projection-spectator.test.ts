import { produce } from "immer";
import { describe, expect, it } from "vitest";
import { starterMatchSetup } from "@/lib/sim/cards";
import { SCENARIOS, type ScenarioId } from "@/lib/sim/client/scenarios";
import {
  HIDDEN_DEF_ID,
  SEATS,
  applyIntent,
  assertConservation,
  createGame,
  facedownCardsOf,
  isHandle,
  legalIntents,
  projectSpectatorState,
  replay,
  seedRng,
  shuffle,
  type CardDefinitionMap,
  type CardInstanceId,
  type GameState,
} from "@/lib/sim/engine";
import { buildState } from "./fixtures/build-state";

const ZONES = [
  "mainDeck",
  "runeDeck",
  "hand",
  "trash",
  "banishment",
  "base",
  "championZone",
  "legendZone",
] as const;

function spectatorHiddenInfo(state: GameState) {
  const hiddenCards = new Set<string>();
  const droppedCollections = new Set<string>();
  for (const seat of SEATS) {
    const player = state.players[seat];
    for (const id of [...player.mainDeck, ...player.runeDeck, ...player.hand]) {
      hiddenCards.add(id);
    }
    for (const id of player.collection ?? []) droppedCollections.add(id);
  }
  for (const bf of state.battlefields) {
    for (const id of facedownCardsOf(bf)) hiddenCards.add(id);
  }
  const visibleDefs = new Set<string>();
  const hiddenDefs = new Set<string>();
  for (const [id, card] of Object.entries(state.cards)) {
    if (hiddenCards.has(id) || droppedCollections.has(id)) hiddenDefs.add(card.defId);
    else visibleDefs.add(card.defId);
  }
  for (const defId of visibleDefs) hiddenDefs.delete(defId);
  hiddenDefs.delete(HIDDEN_DEF_ID);
  return { hiddenCards, droppedCollections, hiddenDefs };
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function expectSizesPreserved(state: GameState, view: GameState): void {
  for (const seat of SEATS) {
    for (const zone of ZONES) {
      expect(view.players[seat][zone], `${seat}.${zone}`).toHaveLength(
        state.players[seat][zone].length,
      );
    }
    expect(view.players[seat].points).toBe(state.players[seat].points);
  }
  expect(view.battlefields).toHaveLength(state.battlefields.length);
  state.battlefields.forEach((bf, index) => {
    const projected = view.battlefields[index]!;
    expect((projected.facedownExtra ?? []).length).toBe((bf.facedownExtra ?? []).length);
    expect(projected.facedown === null).toBe(bf.facedown === null);
  });
}

function expectSpectatorView(state: GameState): GameState {
  const view = projectSpectatorState(state);
  const { hiddenCards, droppedCollections, hiddenDefs } = spectatorHiddenInfo(state);

  expect(() => assertConservation(view)).not.toThrow();
  expectSizesPreserved(state, view);
  expect(Object.keys(view.cards)).toHaveLength(
    Object.keys(state.cards).length - droppedCollections.size,
  );

  for (const id of [...hiddenCards, ...droppedCollections]) {
    expect(view.cards[id as CardInstanceId], `hidden card ${id}`).toBeUndefined();
  }
  const expectedVisible = Object.keys(state.cards)
    .filter((id) => !hiddenCards.has(id) && !droppedCollections.has(id))
    .sort();
  const actualVisible = Object.keys(view.cards)
    .filter((id) => !isHandle(id))
    .sort();
  expect(actualVisible).toEqual(expectedVisible);
  expect(Object.keys(view.cards).filter(isHandle)).toHaveLength(hiddenCards.size);

  const json = JSON.stringify(view);
  const tokens = json.match(/(?<![A-Za-z0-9])c\d+(?!\d)/g) ?? [];
  for (const id of [...hiddenCards, ...droppedCollections]) {
    expect(tokens, `hidden card id ${id} leaked`).not.toContain(id);
  }
  if (hiddenDefs.size > 0) {
    const pattern = new RegExp(
      `(?<![A-Za-z0-9_-])(?:${[...hiddenDefs].map(escapeRegExp).join("|")})(?![A-Za-z0-9_-])`,
    );
    expect(json.match(pattern), "hidden defIds leaked").toBeNull();
  }
  expect(json).not.toContain("seenBy");
  expect(view.rng).toEqual({ state: 0 });
  expect(view.nextInstance).toBe(0);
  expect(view.abilityUses).toEqual({});
  expect(view.turnCounters.abilityPlayed).toEqual({});
  expect("hiddenFinalizedCards" in view).toBe(false);
  return view;
}

function withPermutedHiddenZones(state: GameState, seed: number): GameState {
  let rng = seedRng(seed);
  let next = state;
  for (const seat of SEATS) {
    for (const zone of ["mainDeck", "runeDeck", "hand"] as const) {
      const permuted = shuffle(rng, next.players[seat][zone]);
      rng = permuted.rng;
      next = {
        ...next,
        players: {
          ...next.players,
          [seat]: { ...next.players[seat], [zone]: permuted.items },
        },
      };
    }
  }
  return next;
}

function starterState(seed: number): GameState {
  const setup = starterMatchSetup(seed);
  return createGame(setup.config, setup.defs);
}

function scenarioState(id: ScenarioId): {
  readonly state: GameState;
  readonly defs: CardDefinitionMap;
} {
  const scenario = SCENARIOS[id];
  return {
    state: replay(scenario.config, scenario.intents, scenario.defs).state,
    defs: scenario.defs,
  };
}

describe("projectSpectatorState: starter matches", () => {
  it.each([1, 7])(
    "seed %i hides both hands, decks and private bookkeeping, preserving sizes",
    (seed) => {
      const state = starterState(seed);
      const view = expectSpectatorView(state);
      for (const seat of SEATS) {
        for (const zone of ["mainDeck", "runeDeck", "hand"] as const) {
          expect(view.players[seat][zone].length).toBeGreaterThan(0);
          expect(view.players[seat][zone].every(isHandle), `${seat}.${zone}`).toBe(true);
          view.players[seat][zone].forEach((handle, index) => {
            expect(handle).toBe(`?${seat}:${zone}:${index}`);
            expect(view.cards[handle]).toMatchObject({
              defId: HIDDEN_DEF_ID,
              owner: seat,
            });
          });
        }
      }
    },
  );
});

describe("projectSpectatorState: permutation invariance", () => {
  it.each([1, 7])(
    "starter seed %i is identical after permuting every hidden zone of both seats",
    (seed) => {
      const state = starterState(seed);
      const reference = JSON.stringify(projectSpectatorState(state));
      expect(JSON.stringify(projectSpectatorState(withPermutedHiddenZones(state, seed + 50)))).toBe(
        reference,
      );
    },
  );

  it("interactive setup and decision states are unchanged by hidden-zone permutations", () => {
    const setup = starterMatchSetup(7);
    const interactive = createGame({ ...setup.config, setup: "interactive" }, setup.defs);
    const interactiveRef = JSON.stringify(projectSpectatorState(interactive));
    const interactivePermuted = withPermutedHiddenZones(interactive, 11);
    expect(JSON.stringify(projectSpectatorState(interactivePermuted))).toBe(interactiveRef);

    for (const id of ["decision-look-top", "decision-choose-objects", "decision-yes-no"] as const) {
      const { state } = scenarioState(id);
      const reference = JSON.stringify(projectSpectatorState(state));
      const permuted = withPermutedHiddenZones(state, 23);
      expect(JSON.stringify(projectSpectatorState(permuted)), id).toBe(reference);
    }
  });

  it("removes both collections and ignores hidden facedown order", () => {
    const base = buildState({
      p1: { hand: ["a-unit-1", "a-unit-2"], collection: ["a-unit-3", "a-unit-4"] },
      p2: { hand: ["b-unit-1"], collection: ["b-unit-2"] },
    });
    const state = produce(base, (draft) => {
      const [facedown, extra] = draft.players.p1.hand.splice(0, 2);
      draft.battlefields[0]!.facedown = facedown!;
      draft.battlefields[0]!.facedownExtra = [extra!];
      draft.hiddenFinalizedCards = {
        p1: { 0: draft.players.p1.mainDeck[0]! },
        p2: { 0: draft.players.p2.mainDeck[0]! },
      };
    });

    const view = expectSpectatorView(state);
    expect(view.players.p1.collection).toBeUndefined();
    expect(view.players.p2.collection).toBeUndefined();
    expect(view.battlefields[0]!.facedown).toBe("?p1:facedown.0:0");
    expect(view.battlefields[0]!.facedownExtra).toEqual(["?p1:facedown.0:1"]);

    const reference = JSON.stringify(projectSpectatorState(state));
    const permuted = produce(withPermutedHiddenZones(state, 31), (draft) => {
      draft.players.p1.collection = [...(draft.players.p1.collection ?? [])].reverse();
      draft.players.p2.collection = [...(draft.players.p2.collection ?? [])].reverse();
      const [facedown] = draft.battlefields[0]!.facedownExtra ?? [];
      const extra = draft.battlefields[0]!.facedown!;
      draft.battlefields[0]!.facedown = facedown!;
      draft.battlefields[0]!.facedownExtra = [extra];
    });
    expect(JSON.stringify(projectSpectatorState(permuted))).toBe(reference);
  });
});

describe("projectSpectatorState: interactive setup", () => {
  it("hides both seats' options and picks until and after a pick", () => {
    const setup = starterMatchSetup(7);
    const state = createGame({ ...setup.config, setup: "interactive" }, setup.defs);
    expect(state.setup).toBeDefined();
    const view = expectSpectatorView(state);
    expect(view.setup!.options).toEqual({ p1: [], p2: [] });
    expect(view.setup!.picks).toEqual({ p1: null, p2: null });
    expect(view.setup!.picked).toEqual({ p1: false, p2: false });
    expect(view.setup!.coinWinner).toBeNull();

    const p1Options = [...state.setup!.options.p1];
    const p2Options = [...state.setup!.options.p2];
    const json = JSON.stringify(view);
    for (const option of [...p1Options, ...p2Options]) {
      expect(json).not.toContain(option);
    }
    expect(p1Options.length).toBeGreaterThan(0);
    expect(p2Options.length).toBeGreaterThan(0);

    const afterP1 = applyIntent(
      state,
      { type: "chooseBattlefield", seat: "p1", index: 2 },
      setup.defs,
    ).state;
    const afterView = expectSpectatorView(afterP1);
    expect(afterView.setup!.options).toEqual({ p1: [], p2: [] });
    expect(afterView.setup!.picks).toEqual({ p1: null, p2: null });
    expect(afterView.setup!.picked).toEqual({ p1: true, p2: false });
    const afterJson = JSON.stringify(afterView);
    for (const option of [...p1Options, ...p2Options]) {
      expect(afterJson).not.toContain(option);
    }
  });
});

describe("projectSpectatorState: pending decisions", () => {
  it.each(["decision-look-top", "decision-choose-objects", "decision-yes-no"] as const)(
    "%s hides the options of both seats before and after the decision",
    (id) => {
      const { state, defs } = scenarioState(id);
      expect(state.pendingDecision).not.toBeNull();
      const view = expectSpectatorView(state);
      const decision = state.pendingDecision!;
      const expectedOptions =
        decision.kind === "yesNo" ? [null, null] : decision.options.map(() => null);
      expect(view.pendingDecision).not.toBeNull();
      expect(view.pendingDecision!.kind).toBe(decision.kind);
      expect(view.pendingDecision!.seat).toBe(decision.seat);
      expect(view.pendingDecision!.options).toEqual(expectedOptions);
      expect(view.pendingDecision!.options.every((option) => option === null)).toBe(true);
      expect(view.pendingDecision!.resume).toEqual({});
      const expectedParams =
        decision.params.replacement === true
          ? { replacement: true }
          : Object.fromEntries(
              Object.entries(decision.params).filter(
                ([key]) => key !== "totalMight" && key !== "source",
              ),
            );
      expect(view.pendingDecision!.params).toEqual(expectedParams);

      const decide = legalIntents(state, decision.seat, defs).find(
        (intent) => intent.type === "decide",
      );
      expect(decide).toBeDefined();
      const after = applyIntent(state, decide!, defs).state;
      expectSpectatorView(after);
    },
  );
});

describe("projectSpectatorState: private observations and bookkeeping", () => {
  it("ignores seenBy for hidden-zone cards and strips it from public cards", () => {
    const base = starterState(1);
    const seenInDeck = base.players.p1.mainDeck[0]!;
    const seenBoth = base.players.p2.mainDeck[0]!;
    const publicCard = base.players.p1.legendZone[0]!;
    const state = produce(base, (draft) => {
      draft.cards[seenInDeck]!.seenBy = ["p1"];
      draft.cards[seenBoth]!.seenBy = ["p1", "p2"];
      draft.cards[publicCard]!.seenBy = ["p2"];
      draft.abilityUses = {
        [`${publicCard}:someAbility`]: 2,
        [`${seenInDeck}:someAbility`]: 1,
      };
      draft.turnCounters.abilityPlayed = {
        "p1:someDef:ability": 1,
        "p2:someDef:ability": 2,
      };
    });

    const view = expectSpectatorView(state);
    expect(view.players.p1.mainDeck.every(isHandle)).toBe(true);
    expect(view.players.p1.mainDeck).not.toContain(seenInDeck);
    expect(view.players.p2.mainDeck).not.toContain(seenBoth);
    expect(JSON.stringify(view)).not.toContain("seenBy");
    expect(view.cards[publicCard]).toEqual(base.cards[publicCard]);
    expect(view.abilityUses).toEqual({});
    expect(view.turnCounters.abilityPlayed).toEqual({});
  });

  it("is deterministic and does not modify the input state", () => {
    const state = starterState(7);
    const before = JSON.stringify(state);
    expect(projectSpectatorState(state)).toEqual(projectSpectatorState(state));
    expect(JSON.stringify(state)).toBe(before);
  });
});
