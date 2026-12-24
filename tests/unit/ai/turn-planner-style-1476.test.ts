/**
 * #1476: termos de estilo do planejador (guardar Energy, não se expor, defender,
 * arriscar). Todos valem 0 por padrão: sem eles a decisão é a mesma.
 */
import { produce } from "immer";
import { describe, expect, it } from "vitest";
import { createTurnPlanner, DEFAULT_TURN_PLANNER_WEIGHTS } from "@/lib/sim/ai";
import { botInput, botRng } from "@/lib/sim/ai/bot";
import type { TurnPlannerWeights } from "@/lib/sim/ai/turn-planner";
import { buildState, type BuildOptions } from "@tests/unit/engine/fixtures/build-state";
import { DECK_DEFS } from "@tests/unit/engine/fixtures/decks";
import type { GameState } from "@/lib/sim/engine";

/** Todas as cartas do estado: o que o planejador pode sortear nas zonas ocultas. */
function poolOf(state: GameState) {
  const pool = { p1: { mainDeck: [], runeDeck: [] }, p2: { mainDeck: [], runeDeck: [] } } as Record<
    "p1" | "p2",
    { mainDeck: string[]; runeDeck: string[] }
  >;
  for (const card of Object.values(state.cards)) {
    const def = DECK_DEFS[card.defId];
    if (!def || def.type === "legend" || def.type === "battlefield") continue;
    pool[card.owner][def.type === "rune" ? "runeDeck" : "mainDeck"].push(card.defId);
  }
  return pool;
}

/** Coloca unidades da Base num campo, com o controle de quem as tem. */
function withFields(
  options: BuildOptions,
  fields: readonly { seat: "p1" | "p2"; count: number }[],
): GameState {
  return produce(buildState(options), (draft) => {
    fields.forEach(({ seat, count }, index) => {
      const field = draft.battlefields[index]!;
      field.controller = seat;
      field.units = draft.players[seat].base.splice(0, count);
    });
  });
}

function decide(state: GameState, weights?: Partial<TurnPlannerWeights>) {
  const planner = createTurnPlanner({
    pool: poolOf(state),
    defs: DECK_DEFS,
    budget: 240,
    ...(weights === undefined ? {} : { weights }),
  });
  planner.choose(botInput(state, "p1", DECK_DEFS, { rng: botRng(3, "p1", state.seq) }));
  const decision = planner.lastDecision()!;
  // Sem isto, um pool incompleto cai na heurística e o teste não prova nada.
  expect(decision.simulatedPlays).toBeGreaterThan(0);
  return decision;
}

const STYLE_KEYS = ["reserve", "caution", "guard", "risk"] as const;

describe("turn planner: style weights (#1476)", () => {
  it("are off by default, and weight 0 decides exactly like no weight at all", () => {
    const state = buildState({
      p1: { hand: ["a-action", "a-unit-1"], base: ["a-unit-2"], runes: ["a-rune-fury"] },
      p2: { base: ["b-unit-5"], mainDeck: ["b-unit-3"] },
    });
    for (const key of STYLE_KEYS) expect(DEFAULT_TURN_PLANNER_WEIGHTS[key]).toBe(0);
    expect(decide(state, { reserve: 0, caution: 0, guard: 0, risk: 0 })).toEqual(decide(state));
  }, 60_000);

  it("reserve holds the Energy of an Action card instead of spending it", () => {
    const state = buildState({
      p1: { hand: ["a-action", "a-unit-1"], runes: ["a-rune-fury"] },
      p2: { mainDeck: ["b-unit-3"] },
    });
    expect(decide(state).intent).toMatchObject({ type: "playCard" });
    expect(decide(state, { reserve: 20 }).intent.type).toBe("endTurn");
  }, 60_000);

  it("reserve needs a card that can spend the Energy outside the normal timing", () => {
    const state = buildState({
      p1: { hand: ["a-unit-1"], runes: ["a-rune-fury"] },
      p2: { mainDeck: ["b-unit-3"] },
    });
    expect(decide(state, { reserve: 20 }).intent).toMatchObject({ type: "playCard" });
  }, 60_000);

  it("caution keeps a unit home when a bigger enemy could overrun it", () => {
    const state = buildState({
      p1: { base: ["a-unit-1"] },
      p2: { base: ["b-unit-5"], mainDeck: ["b-unit-3"] },
    });
    expect(decide(state).intent).toMatchObject({ type: "standardMove" });
    expect(decide(state, { caution: 20 }).intent.type).toBe("endTurn");
  }, 60_000);

  it("guard sends the unit to defend the Battlefield that is threatened", () => {
    const state = withFields(
      {
        p1: { base: ["a-unit-1", "a-unit-2"] },
        p2: { base: ["b-unit-1"], mainDeck: ["b-unit-3"] },
      },
      [{ seat: "p1", count: 1 }],
    );
    const held = state.battlefields[0]!.card;
    const taken = state.battlefields[1]!.card;
    expect(decide(state).intent).toMatchObject({ destination: { id: taken } });
    expect(decide(state, { guard: 20 }).intent).toMatchObject({ destination: { id: held } });
  }, 60_000);

  it("risk picks a fight the neutral planner declines", () => {
    const state = withFields(
      {
        p1: { base: ["a-unit-2"] },
        p2: { base: ["b-unit-3", "b-unit-5"], mainDeck: ["b-unit-1"] },
      },
      [
        { seat: "p2", count: 1 },
        { seat: "p2", count: 1 },
      ],
    );
    expect(decide(state).intent.type).toBe("endTurn");
    expect(decide(state, { risk: 20 }).intent).toMatchObject({ type: "standardMove" });
  }, 60_000);
});
