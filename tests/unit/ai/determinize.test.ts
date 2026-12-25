/**
 * Determinização (#127): estados completos plausíveis a partir da projeção.
 * Os estados vêm de 10 turnos de jogo com os decks scriptados do smoke test.
 */

import { produce } from "immer";
import { describe, expect, it } from "vitest";
import { DeterminizeError, determinize, poolFromConfig, type DeterminizePool } from "@/lib/sim/ai";
import {
  applyIntent,
  assertConservation,
  createGame,
  HIDDEN_DEF_ID,
  legalIntents,
  projectState,
  seedRng,
  SEATS,
  type CardDefinition,
  type CardDefinitionMap,
  type GameConfigInput,
  type GameState,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import { SCRIPTED_DEFS, scriptedDuelConfig } from "@/lib/sim/client/fixtures/scripted-decks";

const TURNS = 10;
const MAX_STEPS = 3000;

interface Step {
  readonly state: GameState;
  /** O assento que age agora e os seus intents legais, calculados no estado real. */
  readonly seat: Seat;
  readonly legal: readonly IntentInput[];
}

/** Um jogo de 10 turnos; devolve o estado antes de cada intent. */
function playTurns(config: GameConfigInput, defs: CardDefinitionMap): Step[] {
  let state = createGame(config, defs);
  const steps: Step[] = [];
  for (let n = 0; state.turn.number <= TURNS; n++) {
    if (n >= MAX_STEPS) throw new Error(`No progress after ${MAX_STEPS} steps`);
    const legal = { p1: legalIntents(state, "p1", defs), p2: legalIntents(state, "p2", defs) };
    const seat = SEATS.find((s) => legal[s].some((i) => i.type !== "concede"))!;
    const options = legal[seat].filter((intent) => intent.type !== "concede");
    steps.push({ state, seat, legal: legal[seat] });
    const decides = options.filter((intent) => intent.type === "decide");
    const first = (type: IntentInput["type"]) => options.find((intent) => intent.type === type);
    const pick =
      decides.length > 0
        ? decides[state.seq % decides.length]!
        : (first("mulligan") ??
          first("startGame") ??
          first("playCard") ??
          first("activateAbility") ??
          options[0]!);
    state = applyIntent(state, pick, defs).state;
  }
  steps.push({ state, seat: "p1", legal: legalIntents(state, "p1", defs) });
  return steps;
}

const rngFor = (step: number, salt = 0) => seedRng(step * 7919 + salt);

const CONFIG = scriptedDuelConfig(11);
const POOL = poolFromConfig(CONFIG);
const STEPS = playTurns(CONFIG, SCRIPTED_DEFS);
const LAST = STEPS[STEPS.length - 1]!.state;

/** Quantas cópias de cada defId um dono tem no estado (sem tokens), por tipo de carta. */
function copies(state: GameState, owner: Seat, defs: CardDefinitionMap) {
  const main = new Map<string, number>();
  const runes = new Map<string, number>();
  for (const card of Object.values(state.cards)) {
    const def = defs[card.defId];
    if (card.owner !== owner || card.token || !def) continue;
    if (def.type === "legend" || def.type === "battlefield") continue;
    const into = def.type === "rune" ? runes : main;
    into.set(card.defId, (into.get(card.defId) ?? 0) + 1);
  }
  return { main, runes };
}

function countOf(list: readonly string[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const id of list) out.set(id, (out.get(id) ?? 0) + 1);
  return out;
}

const handOf = (state: GameState, seat: Seat) =>
  state.players[seat].hand
    .map((id) => state.cards[id]!.defId)
    .sort()
    .join(",");

describe("determinize: the sampled state is a full, steppable state", () => {
  it("passes assertConservation and accepts every legal intent of the bot, at every step", () => {
    let checked = 0;
    STEPS.forEach(({ state, seat, legal }, step) => {
      const det = determinize(projectState(state, seat), seat, SCRIPTED_DEFS, POOL, rngFor(step));
      assertConservation(det);
      for (const intent of legal) {
        // A continuação de uma decisão pendente é privada: o `decide` não é steppável.
        if (intent.type === "decide") continue;
        expect(
          () => applyIntent(det, intent, SCRIPTED_DEFS),
          `${step}: ${JSON.stringify(intent)}`,
        ).not.toThrow();
        checked += 1;
      }
    });
    expect(checked).toBeGreaterThan(STEPS.length);
  }, 120_000);

  it("offers the bot the same legal intents as the real state", () => {
    const key = (intents: readonly IntentInput[]) => intents.map((i) => JSON.stringify(i)).sort();
    STEPS.forEach(({ state, seat, legal }, step) => {
      if (state.pendingDecision !== null) return;
      const det = determinize(
        projectState(state, seat),
        seat,
        SCRIPTED_DEFS,
        POOL,
        rngFor(step, 1),
      );
      expect(key(legalIntents(det, seat, SCRIPTED_DEFS)), `step ${step}`).toEqual(key(legal));
    });
  }, 120_000);
});

describe("determinize: the draw changes nothing the bot sees", () => {
  it("projectState(determinize(view)) equals view, for both seats, at every step", () => {
    STEPS.forEach(({ state }, step) => {
      for (const seat of SEATS) {
        const view = projectState(state, seat);
        const det = determinize(
          view,
          seat,
          SCRIPTED_DEFS,
          POOL,
          rngFor(step, seat === "p1" ? 2 : 3),
        );
        expect(projectState(det, seat), `step ${step} ${seat}`).toEqual(view);
      }
    });
  }, 120_000);

  it("keeps the zone sizes and leaves no placeholder behind", () => {
    const det = determinize(projectState(LAST, "p1"), "p1", SCRIPTED_DEFS, POOL, rngFor(1));
    for (const seat of SEATS) {
      for (const zone of ["mainDeck", "runeDeck", "hand", "trash", "base"] as const) {
        expect(det.players[seat][zone], `${seat}.${zone}`).toHaveLength(
          LAST.players[seat][zone].length,
        );
      }
    }
    expect(Object.values(det.cards).some((card) => card.defId === HIDDEN_DEF_ID)).toBe(false);
  });

  it("restores nextInstance above every id of the state, and a fresh rng", () => {
    const det = determinize(projectState(LAST, "p2"), "p2", SCRIPTED_DEFS, POOL, rngFor(5));
    const numbers = Object.keys(det.cards).map((id) => Number(id.slice(1)));
    expect(det.nextInstance).toBeGreaterThan(Math.max(...numbers));
    expect(det.rng).not.toEqual({ state: 0 });
    expect(det.rng).not.toEqual(LAST.rng);
  });
});

describe("determinize: references to hidden cards", () => {
  it("maps a relabelled reference (outside the zones) back to a card of the same zone", () => {
    const hand = LAST.players.p2.hand;
    expect(hand.length).toBeGreaterThan(1);
    const state = produce(LAST, (draft) => {
      draft.linked = { [`${hand[1]!}:note`]: [hand[1]!, hand[0]!] };
    });
    const view = projectState(state, "p1");
    for (let seed = 1; seed <= 4; seed++) {
      const det = determinize(view, "p1", SCRIPTED_DEFS, POOL, seedRng(seed));
      assertConservation(det);
      const [key, ids] = Object.entries(det.linked)[0]!;
      expect(key).toMatch(/^c\d+:note$/);
      expect(ids).toHaveLength(2);
      for (const id of ids!) expect(det.players.p2.hand).toContain(id);
      expect(projectState(det, "p1")).toEqual(view);
    }
  });
});

describe("determinize: seeds", () => {
  const view = projectState(LAST, "p1");
  // Pool do oponente maior que o deck real: o catálogo do online.
  const big: DeterminizePool = {
    ...POOL,
    p2: { ...POOL.p2, mainDeck: [...POOL.p2.mainDeck, ...POOL.p2.mainDeck] },
  };

  it("the same seed gives the same state", () => {
    const a = determinize(view, "p1", SCRIPTED_DEFS, POOL, seedRng(99));
    const b = determinize(view, "p1", SCRIPTED_DEFS, POOL, seedRng(99));
    expect(a).toEqual(b);
  });

  it("different seeds give different opponent hands (pool large enough)", () => {
    const hands = new Set<string>();
    for (let seed = 1; seed <= 12; seed++) {
      hands.add(handOf(determinize(view, "p1", SCRIPTED_DEFS, big, seedRng(seed)), "p2"));
    }
    expect(hands.size).toBeGreaterThan(1);
  });

  it("shuffles the bot's own deck: same contents, different order", () => {
    const orders = new Set<string>();
    const contents = new Set<string>();
    for (let seed = 1; seed <= 8; seed++) {
      const det = determinize(view, "p1", SCRIPTED_DEFS, POOL, seedRng(seed));
      const ids = det.players.p1.mainDeck.map((id) => det.cards[id]!.defId);
      orders.add(ids.join(","));
      contents.add([...ids].sort().join(","));
    }
    expect(orders.size).toBeGreaterThan(1);
    expect(contents.size).toBe(1);
  });
});

describe("determinize: the pool", () => {
  it("never uses a card more times than the pool has copies, at every step", () => {
    STEPS.forEach(({ state, seat }, step) => {
      const det = determinize(
        projectState(state, seat),
        seat,
        SCRIPTED_DEFS,
        POOL,
        rngFor(step, 4),
      );
      for (const owner of SEATS) {
        const used = copies(det, owner, SCRIPTED_DEFS);
        for (const [kind, map] of [
          ["mainDeck", used.main],
          ["runeDeck", used.runes],
        ] as const) {
          const available = countOf(POOL[owner][kind]);
          for (const [defId, n] of map) {
            expect(n, `step ${step} ${owner} ${defId}`).toBeLessThanOrEqual(
              available.get(defId) ?? 0,
            );
          }
        }
      }
    });
  }, 60_000);

  it("with a bigger pool the copies are still respected and the seen cards leave the pool", () => {
    const big: DeterminizePool = {
      ...POOL,
      p2: { ...POOL.p2, mainDeck: [...POOL.p2.mainDeck, ...POOL.p2.mainDeck] },
    };
    for (let seed = 1; seed <= 6; seed++) {
      const det = determinize(projectState(LAST, "p1"), "p1", SCRIPTED_DEFS, big, seedRng(seed));
      const available = countOf(big.p2.mainDeck);
      for (const [defId, n] of copies(det, "p2", SCRIPTED_DEFS).main) {
        expect(n).toBeLessThanOrEqual(available.get(defId) ?? 0);
      }
      // O que o bot já viu do oponente (trash, board) fica como está.
      expect(det.players.p2.trash).toEqual(LAST.players.p2.trash);
      expect(det.players.p2.base).toEqual(LAST.players.p2.base);
    }
  });

  it("an exact pool gives the opponent exactly the unseen cards of the real deck", () => {
    const det = determinize(projectState(LAST, "p1"), "p1", SCRIPTED_DEFS, POOL, rngFor(7));
    expect(copies(det, "p2", SCRIPTED_DEFS)).toEqual(copies(LAST, "p2", SCRIPTED_DEFS));
  });

  // O pool do oponente é um palpite (#1521): curto, ele é repetido.
  it("repeats an opponent's guess shorter than the hidden zones", () => {
    const view = projectState(LAST, "p1");
    const short = { ...POOL, p2: { ...POOL.p2, mainDeck: POOL.p2.mainDeck.slice(0, 5) } };
    const det = determinize(view, "p1", SCRIPTED_DEFS, short, seedRng(1));
    expect(projectState(det, "p1")).toEqual(view);
    assertConservation(det);
  });

  it("throws when the opponent's pool is empty", () => {
    const empty = { ...POOL, p2: { ...POOL.p2, mainDeck: [] } };
    expect(() =>
      determinize(projectState(LAST, "p1"), "p1", SCRIPTED_DEFS, empty, seedRng(1)),
    ).toThrow(DeterminizeError);
  });

  it("throws when the bot's own pool does not match its own deck", () => {
    const wrong: DeterminizePool = {
      ...POOL,
      p1: { ...POOL.p1, mainDeck: [...POOL.p1.mainDeck, "a-unit-1"] },
    };
    expect(() =>
      determinize(projectState(LAST, "p1"), "p1", SCRIPTED_DEFS, wrong, seedRng(1)),
    ).toThrow(DeterminizeError);
  });

  it("throws on a visible card with no definition", () => {
    const champion = LAST.cards[LAST.players.p2.legendZone[0]!]!.defId;
    const defs = Object.fromEntries(
      Object.entries(SCRIPTED_DEFS).filter(([id]) => id !== champion),
    );
    expect(() => determinize(projectState(LAST, "p1"), "p1", defs, POOL, seedRng(1))).toThrow(
      DeterminizeError,
    );
  });
});

describe("determinize: Facedown cards come from cards with Hidden", () => {
  const HIDER: CardDefinition = {
    id: "b-hider",
    name: "Hider",
    type: "unit",
    domains: ["mind"],
    energyCost: 1,
    powerCost: [],
    might: 1,
    tags: [],
    keywords: [{ id: "hidden" }],
  };
  const DEFS: CardDefinitionMap = { ...SCRIPTED_DEFS, "b-hider": HIDER };

  /** O último estado com uma carta da mão de p2 virada Facedown no battlefield 0 (um Hider). */
  function withFacedown(): { state: GameState; pool: DeterminizePool } {
    const card = LAST.players.p2.hand[0]!;
    const was = LAST.cards[card]!.defId;
    const at = POOL.p2.mainDeck.indexOf(was);
    const state = produce(LAST, (draft) => {
      draft.cards[card]!.defId = "b-hider";
      draft.players.p2.hand = draft.players.p2.hand.filter((id) => id !== card);
      draft.battlefields[0]!.facedown = card;
    });
    const mainDeck = POOL.p2.mainDeck.map((id, i) => (i === at ? "b-hider" : id));
    return { state, pool: { ...POOL, p2: { ...POOL.p2, mainDeck } } };
  }

  it("fills the opponent's Facedown with a Hidden card and keeps the view", () => {
    const { state, pool } = withFacedown();
    const view = projectState(state, "p1");
    expect(view.cards[view.battlefields[0]!.facedown!]!.defId).toBe(HIDDEN_DEF_ID);
    for (let seed = 1; seed <= 6; seed++) {
      const det = determinize(view, "p1", DEFS, pool, seedRng(seed));
      assertConservation(det);
      expect(projectState(det, "p1")).toEqual(view);
      const facedown = det.cards[det.battlefields[0]!.facedown!]!;
      expect(facedown.defId).toBe("b-hider");
      expect(facedown.controller).toBe("p2");
    }
  });

  it("keeps a Facedown card the bot saw (seenBy) as it is", () => {
    const { state, pool } = withFacedown();
    const facedown = state.battlefields[0]!.facedown!;
    const seen = produce(state, (draft) => {
      draft.cards[facedown]!.seenBy = ["p1"];
    });
    const view = projectState(seen, "p1");
    const det = determinize(view, "p1", DEFS, pool, seedRng(1));
    expect(det.battlefields[0]!.facedown).toBe(facedown);
    expect(projectState(det, "p1")).toEqual(view);
  });

  it("draws a guessed Facedown from `hidden` when the guess has no card with Hidden", () => {
    const { state } = withFacedown();
    const view = projectState(state, "p1");
    const guess = { ...POOL, p2: { ...POOL.p2, hidden: ["b-hider"] } };
    const det = determinize(view, "p1", DEFS, guess, seedRng(1));
    expect(det.cards[det.battlefields[0]!.facedown!]!.defId).toBe("b-hider");
    expect(projectState(det, "p1")).toEqual(view);
    assertConservation(det);
  });

  it("throws when no card with Hidden is left for the Facedown", () => {
    const { state, pool } = withFacedown();
    const noHidden: DeterminizePool = {
      ...pool,
      p2: {
        ...pool.p2,
        mainDeck: pool.p2.mainDeck.map((id) => (id === "b-hider" ? "b-unit-1" : id)),
      },
    };
    expect(() => determinize(projectState(state, "p1"), "p1", DEFS, noHidden, seedRng(1))).toThrow(
      /Hidden/,
    );
  });
});
