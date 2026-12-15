import { produce, type Draft } from "immer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { findCatalogCard, hasRulesScript, cardRulesSupport } from "@/lib/sim/cards";
import { CARD_OVERRIDES, toCardDefinition } from "@/lib/sim/cards/to-card-definition";
import { DECK_DEFS } from "@/lib/sim/client/fixtures/decks";
import {
  assertConservation,
  COMBAT_CLEANUP_STEPS,
  combatResolutionStep,
  DEFAULT_RULES,
  hashState,
  settleChain,
  type CardDefinition,
  type CardDefinitionMap,
  type EngineRules,
  type GameEvent,
  type GameState,
  type Seat,
} from "@/lib/sim/engine";
import { buildState } from "../../engine/fixtures/build-state";

const symbol = toCardDefinition(findCatalogCard("Symbol of the Solari")!, CARD_OVERRIDES);
const soldier: CardDefinition = {
  id: "t-soldier",
  name: "t-soldier",
  type: "unit",
  domains: ["body"],
  energyCost: 0,
  powerCost: [],
  might: 3,
  tags: [],
};
const DEFS: CardDefinitionMap = {
  ...DECK_DEFS,
  [symbol.id]: symbol,
  [soldier.id]: soldier,
};

interface TieOptions {
  readonly attacker: Seat;
  readonly symbolOwner: Seat;
  readonly symbolAtBattlefield?: boolean;
}

function tieRun(options: TieOptions, rules: EngineRules = DEFAULT_RULES) {
  const base = buildState({
    p1: { base: [soldier.id, ...(options.symbolOwner === "p1" ? [symbol.id] : [])] },
    p2: { base: [soldier.id, ...(options.symbolOwner === "p2" ? [symbol.id] : [])] },
  });
  const p1Unit = base.players.p1.base[0]!;
  const p2Unit = base.players.p2.base[0]!;
  const symbolId = base.players[options.symbolOwner].base.find(
    (id) => base.cards[id]!.defId === symbol.id,
  )!;
  const attackerUnit = options.attacker === "p1" ? p1Unit : p2Unit;
  const defenderUnit = options.attacker === "p1" ? p2Unit : p1Unit;
  const defender = options.attacker === "p1" ? "p2" : "p1";
  const bf = base.battlefields[0]!.card;
  let events: GameEvent[] = [];
  const state = produce(base, (draft: Draft<GameState>) => {
    for (const [seat, unit] of [
      ["p1", p1Unit],
      ["p2", p2Unit],
    ] as const) {
      const bfIndex = 0;
      draft.players[seat].base = draft.players[seat].base.filter((id) => id !== unit);
      draft.battlefields[bfIndex]!.units.push(unit);
    }
    draft.players[options.symbolOwner].base = draft.players[options.symbolOwner].base.filter(
      (id) => id !== symbolId,
    );
    if (options.symbolAtBattlefield) draft.battlefields[0]!.gear.push(symbolId);
    else draft.players[options.symbolOwner].base.push(symbolId);
    const field = draft.battlefields[0]!;
    field.controller = defender;
    field.contestedBy = options.attacker;
    draft.chain.priority = null;
    draft.showdown = {
      battlefield: bf,
      kind: "combat",
      focus: null,
      focusPasses: [],
      combat: {
        attacker: options.attacker,
        defender,
        designations: { [attackerUnit]: "attacker", [defenderUnit]: "defender" },
        step: "resolution",
      },
    };
    draft.pendingTasks = [];
    const ctx = { defs: DEFS, events, rules };
    // The spy prevents the 3d recall, so both sides are still there: a tie.
    combatResolutionStep(draft, bf, ctx);
    events = [...events, ...settleChain(draft, { defs: DEFS, rules })];
  });
  assertConservation(state);
  return { state, events, p1Unit, p2Unit, symbolId, bf };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Symbol of the Solari (#367): tie replacement", () => {
  it("is registered, Trainer-ready, and has an attacker-only combatTie replacement", () => {
    expect(hasRulesScript("Symbol of the Solari")).toBe(true);
    expect(cardRulesSupport(findCatalogCard("Symbol of the Solari")!)).toBe(true);
    expect(symbol.abilities?.[0]).toMatchObject({
      kind: "replacement",
      event: "combatTie",
      condition: { kind: "attacker" },
      mode: "instead",
    });
  });

  it("recalls ALL units of both sides instead of restaging when the controller is the attacker; gear stays", () => {
    vi.spyOn(COMBAT_CLEANUP_STEPS, "recallAttackers").mockReturnValue(false);
    const { state, events, p1Unit, p2Unit, symbolId, bf } = tieRun({
      attacker: "p1",
      symbolOwner: "p1",
    });
    expect(state.players.p1.base).toContain(p1Unit);
    expect(state.players.p2.base).toContain(p2Unit);
    expect(state.battlefields[0]!.units).toEqual([]);
    expect(state.players.p1.base).toContain(symbolId);
    expect(events).toContainEqual({ kind: "recalled", card: p1Unit, seat: "p1" });
    expect(events).toContainEqual({ kind: "recalled", card: p2Unit, seat: "p2" });
    expect(state.battlefields[0]!.staged).toEqual({ showdown: false, combat: false });
    expect(
      events.some((event) => event.kind === "combatEnded" && event.result === "noResult"),
    ).toBe(true);
    expect(state.showdown).toBeNull();
    expect(state.battlefields[0]!.contestedBy).toBeNull();
    expect(events.some((event) => event.kind === "combatStaged")).toBe(false);
    expect(bf).toBe(state.battlefields[0]!.card);
  });

  it("does nothing when the source's controller is the defender (opponent is the attacker)", () => {
    vi.spyOn(COMBAT_CLEANUP_STEPS, "recallAttackers").mockReturnValue(false);
    const { state, events, p1Unit, p2Unit } = tieRun({
      attacker: "p2",
      symbolOwner: "p1",
    });
    expect(state.battlefields[0]!.units).toContain(p1Unit);
    expect(state.battlefields[0]!.units).toContain(p2Unit);
    expect(
      events.some(
        (event) => event.kind === "recalled" && (event.card === p1Unit || event.card === p2Unit),
      ),
    ).toBe(false);
    expect(events.some((event) => event.kind === "combatStaged")).toBe(true);
  });

  it("does nothing when the gear's controller is not the attacker even if the gear is at the battlefield", () => {
    vi.spyOn(COMBAT_CLEANUP_STEPS, "recallAttackers").mockReturnValue(false);
    const { state, events, p1Unit, p2Unit } = tieRun({
      attacker: "p1",
      symbolOwner: "p2",
    });
    expect(state.battlefields[0]!.units).toContain(p1Unit);
    expect(state.battlefields[0]!.units).toContain(p2Unit);
    expect(
      events.some(
        (event) => event.kind === "recalled" && (event.card === p1Unit || event.card === p2Unit),
      ),
    ).toBe(false);
    expect(events.some((event) => event.kind === "combatStaged")).toBe(true);
  });

  it("is deterministic across identical runs and replays", () => {
    vi.spyOn(COMBAT_CLEANUP_STEPS, "recallAttackers").mockReturnValue(false);
    const first = tieRun({ attacker: "p1", symbolOwner: "p1" });
    const second = tieRun({ attacker: "p1", symbolOwner: "p1" });
    expect(hashState(first.state)).toBe(hashState(second.state));
    const saved = JSON.parse(JSON.stringify(first.state)) as GameState;
    expect(hashState(saved)).toBe(hashState(first.state));
  });
});
