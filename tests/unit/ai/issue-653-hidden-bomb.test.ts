import { describe, expect, it } from "vitest";
import { determinize, poolFromConfig } from "@/lib/sim/ai";
import {
  applyIntent,
  assertConservation,
  createGame,
  hashState,
  HIDDEN_DEF_ID,
  legalIntents,
  projectState,
  replay,
  SEATS,
  seedRng,
  type CardDefinition,
  type CardDefinitionMap,
  type GameConfigInput,
  type GameState,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import { DECK_DEFS } from "@/lib/sim/client/fixtures/decks";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  becomeField,
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  settle,
} from "../scripts/issue-345/helpers";

const ornn = free("Ornn - Blacksmith");
const machete = def("Hunter's Machete");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const bomb = free("Bomb");
const nocturne = def("Nocturne - Horrifying");
const defs: CardDefinitionMap = {
  ...DECK_DEFS,
  ...defsOf(ornn, machete, sergeant, gust, bomb, nocturne),
};

/** O pool exato de uma partida a partir das cartas ainda existentes no estado. */
function poolOf(state: GameState, defsMap: CardDefinitionMap) {
  const seatPool = (seat: Seat) => {
    const owned = Object.values(state.cards).filter(
      (card) => card.owner === seat && card.token !== true,
    );
    const typeOf = (id: string) => defsMap[id]?.type;
    return {
      mainDeck: owned
        .filter((card) => ["unit", "gear", "spell"].includes(typeOf(card.defId) ?? ""))
        .map((card) => card.defId),
      runeDeck: owned.filter((card) => typeOf(card.defId) === "rune").map((card) => card.defId),
    };
  };
  return { p1: seatPool("p1"), p2: seatPool("p2") };
}

/** Avança a partida respondendo decisões até a Chain ter a combinação pedida. */
function driveUntil(
  game: ReturnType<typeof makeGame>,
  done: (state: GameState) => boolean,
): GameState {
  for (let guard = 0; guard < 80; guard += 1) {
    const state = game.state;
    if (done(state)) return state;
    const decision = state.pendingDecision;
    if (decision !== null) {
      if (decision.kind === "orderItems") game.decide(decision.options as string[]);
      else if (decision.kind === "chooseObjects") game.decide([]);
      else if (decision.kind === "yesNo") game.decide(true);
      else if (decision.kind === "chooseLocation") {
        game.decide((decision.options as string[])[0]!);
      } else throw new Error(`Unexpected decision ${decision.kind}`);
      continue;
    }
    if (state.chain.items.length > 0) {
      game.passBoth();
      continue;
    }
    throw new Error(`The game stopped before the expected Chain: ${JSON.stringify(state.status)}`);
  }
  throw new Error("The game did not reach the expected Chain");
}

/** Resolve a Chain determinizada até o fim (respondendo decisões legais), sem nunca lançar. */
function settleState(state: GameState, defsMap: CardDefinitionMap): GameState {
  let current = state;
  for (let guard = 0; guard < 120; guard += 1) {
    if (current.pendingDecision !== null) {
      const seat = current.pendingDecision.seat;
      const intent = legalIntents(current, seat, defsMap).find(
        (candidate) => candidate.type === "decide" || candidate.type === "concede",
      );
      if (intent === undefined || intent.type !== "decide") {
        throw new Error(`No legal decision for ${seat}`);
      }
      current = applyIntent(current, intent, defsMap).state;
      continue;
    }
    if (current.chain.items.length === 0) return current;
    const seat = current.chain.priority;
    if (seat === null) return current;
    const intent = legalIntents(current, seat, defsMap).find(
      (candidate) => candidate.type === "passPriority",
    );
    if (intent === undefined) return current;
    current = applyIntent(current, intent, defsMap).state;
  }
  throw new Error("The determinized Chain did not settle");
}

function noHiddenDefinition(state: GameState): void {
  for (const item of state.chain.items) {
    expect((item.payload as { defId?: string }).defId, item.id).not.toBe(HIDDEN_DEF_ID);
  }
  for (const trigger of state.pendingTriggers) {
    expect(trigger.defId, trigger.id).not.toBe(HIDDEN_DEF_ID);
  }
}

describe("#653: Bomb Deploy/Deathknell triggers after a Bomb token ceases to exist", () => {
  function staged(): { state: GameState; defs: CardDefinitionMap } {
    const game = makeGame(
      {
        p1: {
          base: [ornn.id],
          mainDeck: [gust.id, machete.id, sergeant.id, gust.id, sergeant.id, gust.id],
        },
        p2: { base: [bomb.id, bomb.id], mainDeck: Array<string>(5).fill(gust.id) },
      },
      defs,
    );
    becomeField(game, 0, "Vanguard Sergeant", "p1");
    const [mine] = namedIn(game, "p1", "base", ornn.id);
    placeAt(game, 0, "p1", [mine!]);
    const bombs = namedIn(game, "p2", "base", bomb.id);
    game.edit((draft) => {
      draft.players.p2.base = [];
      draft.battlefields[0]!.gear = [...bombs];
    });
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    game.apply({ type: "endTurn", seat: "p2" });
    settle(game);
    const state = driveUntil(game, (current) => {
      const abilities = current.chain.items.map((item) => item.abilityId);
      return (
        abilities.includes("onHoldLookGear") &&
        abilities.includes("kw:deploy:0") &&
        abilities.some((id) => id?.startsWith("kw:deathknell")) &&
        current.chain.items.some(
          (item) => item.sourceId !== undefined && !Object.hasOwn(current.cards, item.sourceId),
        )
      );
    });
    return { state, defs: game.defs };
  }

  it("keeps the public Bomb payload in both projections and never resolves __hidden__", () => {
    const { state, defs: runtimeDefs } = staged();
    const retired = state.chain.items.find(
      (item) =>
        item.abilityId === "kw:deploy:0" &&
        item.sourceId !== undefined &&
        !Object.hasOwn(state.cards, item.sourceId),
    );
    expect(retired, "a Deploy trigger whose Bomb token already ceased to exist").toBeDefined();
    const pool = poolOf(state, runtimeDefs);
    for (const seat of ["p1", "p2"] as const) {
      const view = projectState(state, seat);
      const visibleItem = view.chain.items.find((item) => item.id === retired!.id)!;
      expect(visibleItem.payload).toMatchObject({ defId: bomb.id, ability: { id: "kw:deploy:0" } });
      for (let seed = 1; seed <= 3; seed += 1) {
        const det = determinize(view, seat, runtimeDefs, pool, seedRng(seed));
        assertConservation(det);
        noHiddenDefinition(det);
        expect(projectState(det, seat)).toEqual(view);
        expect(() => settleState(det, runtimeDefs)).not.toThrow();
      }
    }
  });
});

describe("#653: hidden-source Chain items and pending triggers in determinize", () => {
  it("replaces __hidden__ with the rebuilt definition or a neutral trigger and resolves", () => {
    const game = makeGame(
      {
        p1: {
          hand: [ornn.id],
          mainDeck: [nocturne.id, machete.id, machete.id, machete.id, machete.id, machete.id],
        },
        p2: { mainDeck: Array<string>(4).fill(machete.id) },
      },
      defs,
    );
    game.edit((draft) => {
      draft.runePools.p1.energy = 5;
      draft.runePools.p1.power.calm = 1;
    });
    game.play(ornn.id);
    settle(game);
    let state = game.state;
    expect(state.pendingTriggers.some((trigger) => trigger.abilityId === "lookedPlayMe")).toBe(
      true,
    );
    const runtimeDefs = game.defs;
    const pool = poolOf(state, runtimeDefs);
    for (const seat of ["p1", "p2"] as const) {
      const view = projectState(state, seat);
      if (seat === "p2") {
        expect(view.pendingTriggers.some((trigger) => trigger.defId === HIDDEN_DEF_ID)).toBe(true);
      }
      for (let seed = 1; seed <= 3; seed += 1) {
        const det = determinize(view, seat, runtimeDefs, pool, seedRng(seed));
        assertConservation(det);
        noHiddenDefinition(det);
        expect(projectState(det, seat)).toEqual(view);
      }
    }
    // Resolve o look de Ornn para o gatilho de Nocturne ir para a Chain (agora
    // sem decisão pendente na raiz) e repete a determinização sobre a Chain.
    state = driveUntil(
      game,
      (current) =>
        current.pendingDecision === null &&
        current.chain.items.some((item) => item.abilityId === "lookedPlayMe"),
    );
    const chainPool = poolOf(state, runtimeDefs);
    for (const seat of ["p1", "p2"] as const) {
      const view = projectState(state, seat);
      expect(
        view.chain.items.some(
          (item) => (item.payload as { defId?: string }).defId === HIDDEN_DEF_ID,
        ),
      ).toBe(true);
      for (let seed = 1; seed <= 3; seed += 1) {
        const det = determinize(view, seat, runtimeDefs, chainPool, seedRng(seed));
        assertConservation(det);
        noHiddenDefinition(det);
        expect(projectState(det, seat)).toEqual(view);
        expect(() => settleState(det, runtimeDefs)).not.toThrow();
      }
    }
  });
});

describe("#653: the staged Bomb Chain replays and hashes the same", () => {
  const scriptedOrnn: CardDefinition = {
    ...free("Ornn - Blacksmith"),
    abilities: CARD_SCRIPTS["Ornn - Blacksmith"]!.abilities,
  };
  const sower: CardDefinition = {
    id: "t-bomb-sower",
    name: "Test Bomb Sower",
    type: "spell",
    domains: ["mind"],
    energyCost: 0,
    powerCost: [],
    tags: [],
    effect: { kind: "playToken", token: "Bomb", count: 2, location: "chosenBattlefield" },
  };
  const matchDefs: CardDefinitionMap = {
    ...DECK_DEFS,
    ...defsOf(scriptedOrnn, sower),
  };
  const config: GameConfigInput = {
    seed: 7,
    mode: "duel",
    firstPlayer: "p1",
    players: {
      p1: {
        legend: "a-legend",
        champion: "a-champion",
        mainDeck: Array<string>(6).fill(scriptedOrnn.id),
        runeDeck: [
          ...Array<string>(6).fill("a-rune-fury"),
          ...Array<string>(6).fill("a-rune-calm"),
        ],
        battlefields: ["a-bf-1", "a-bf-2", "a-bf-3"],
      },
      p2: {
        legend: "b-legend",
        champion: "b-champion",
        mainDeck: Array<string>(6).fill(sower.id),
        runeDeck: [
          ...Array<string>(6).fill("b-rune-mind"),
          ...Array<string>(6).fill("b-rune-body"),
        ],
        battlefields: ["b-bf-1", "b-bf-2", "b-bf-3"],
      },
    },
  };

  function pick(state: GameState, played: Record<Seat, number>): IntentInput | undefined {
    const all = SEATS.flatMap((seat) =>
      legalIntents(state, seat, matchDefs)
        .map((intent) => ({ seat, intent }))
        .filter(({ intent }) => intent.type !== "concede"),
    );
    if (all.length === 0) return undefined;
    const first = (pred: (entry: (typeof all)[number]) => boolean) => all.find(pred)?.intent;
    const setup =
      first(({ intent }) => intent.type === "startGame") ??
      first(({ intent }) => intent.type === "mulligan");
    if (setup !== undefined) return setup;
    if (state.pendingDecision !== null) {
      const decide = all.find(({ intent }) => intent.type === "decide");
      if (decide !== undefined) return decide.intent;
    }
    const battlefield = state.battlefields[0]!.card;
    const play = all.find(({ seat, intent }) => intent.type === "playCard" && played[seat] < 1);
    if (play !== undefined) return play.intent;
    const move = all.find(
      ({ intent }) =>
        intent.type === "standardMove" &&
        intent.destination.kind === "battlefield" &&
        intent.destination.id === battlefield,
    );
    if (move !== undefined) return move.intent;
    const pass = first(({ intent }) => intent.type === "passPriority");
    if (state.chain.items.length > 0 && pass !== undefined) return pass;
    const end = first(({ intent }) => intent.type === "endTurn");
    if (end !== undefined) return end;
    return all[0]!.intent;
  }

  it("determinizes the retired Bomb item and the log replays to the same hash", () => {
    let state = createGame(config, matchDefs);
    const log: IntentInput[] = [];
    const played: Record<Seat, number> = { p1: 0, p2: 0 };
    const pool = poolFromConfig(config);
    let checkedChain = false;
    for (let step = 0; step < 60 && state.status.kind !== "finished"; step += 1) {
      const retired = state.chain.items.some(
        (item) => item.sourceId !== undefined && !Object.hasOwn(state.cards, item.sourceId),
      );
      if (retired) {
        checkedChain = true;
        for (const seat of SEATS) {
          const view = projectState(state, seat);
          for (let seed = 1; seed <= 2; seed += 1) {
            const det = determinize(view, seat, matchDefs, pool, seedRng(seed));
            assertConservation(det);
            noHiddenDefinition(det);
            expect(projectState(det, seat)).toEqual(view);
            if (det.pendingDecision === null) {
              expect(() => settleState(det, matchDefs)).not.toThrow();
            }
          }
        }
      }
      const intent = pick(state, played);
      if (intent === undefined) break;
      if (intent.type === "playCard") played[intent.seat] += 1;
      state = applyIntent(state, intent, matchDefs).state;
      log.push(intent);
    }
    expect(checkedChain).toBe(true);
    const replayed = replay(config, log, matchDefs);
    expect(hashState(replayed.state)).toBe(hashState(state));
    expect(hashState(replay(config, log, matchDefs).state)).toBe(hashState(state));
  });
});
