import { describe, expect, it } from "vitest";
import {
  DEFAULT_RULES,
  getMight,
  moveCard,
  type CardDefinition,
  type CardInstanceId,
} from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, free, makeGame, namedIn, resolveAll } from "./helpers";

const ahri = def("Ahri - Nine-Tailed Fox");
const filler = free("Vanguard Sergeant");
const rune = def("Mind Rune");

const unit = (id: string, might: number): CardDefinition => ({
  id,
  name: id,
  type: "unit",
  domains: [],
  energyCost: 0,
  powerCost: [],
  might,
  tags: [],
});

const attacker = unit("test-attacker", 3);
const weakAttacker = unit("test-weak-attacker", 1);
const defender = unit("test-defender", 4);
const bystander = unit("test-bystander", 2);
const defs = defsOf(ahri, filler, rune, attacker, weakAttacker, defender, bystander);
const providers = DEFAULT_RULES.effectProviders;

function combatOn(
  battlefieldController: "p1" | "p2" | null,
  attackerDef: CardDefinition,
  defenderDef: CardDefinition = defender,
) {
  const game = makeGame(
    {
      p1: { legend: ahri.id, base: [defenderDef.id], mainDeck: [filler.id] },
      p2: { base: [attackerDef.id, bystander.id], mainDeck: [filler.id] },
    },
    defs,
  );
  const defId = namedIn(game, "p1", "base", defenderDef.id)[0]!;
  const atk = namedIn(game, "p2", "base", attackerDef.id)[0]!;
  const field = game.state.battlefields[0]!.card;
  game.edit((draft) => {
    moveCard(draft, defId, { zone: "battlefield", battlefield: 0, slot: "units" });
    draft.battlefields[0]!.controller = battlefieldController;
    draft.turn.turnPlayer = "p2";
    draft.chain.priority = "p2";
  });
  game.apply({
    type: "standardMove",
    seat: "p2",
    unitIds: [atk],
    destination: { kind: "battlefield", id: field },
  });
  return { game, atk, defId };
}

const mightOf = (game: ReturnType<typeof makeGame>, id: CardInstanceId) =>
  getMight(game.state, game.defs, id, providers);

describe("Ahri - Nine-Tailed Fox: When an enemy unit attacks a battlefield you control, give it -1 Might this turn (min 1).", () => {
  it("is registered", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Ahri - Nine-Tailed Fox")).toBe(true);
  });

  it("gives the attacking enemy unit -1 Might this turn, to a minimum of 1", () => {
    const { game, atk, defId } = combatOn("p1", attacker);
    expect(game.state.pendingDecision).toBeNull();
    expect(mightOf(game, atk)).toBe(3);
    resolveAll(game);
    expect(mightOf(game, atk)).toBe(2);
    expect(mightOf(game, defId)).toBe(4);
  });

  it("stays at 1 Might when the attacker's Might is 1", () => {
    const { game, atk } = combatOn("p1", weakAttacker);
    expect(mightOf(game, atk)).toBe(1);
    resolveAll(game);
    expect(mightOf(game, atk)).toBe(1);
  });

  it("does not trigger on a battlefield its controller does not control", () => {
    const { game, atk } = combatOn("p2", attacker);
    resolveAll(game);
    expect(mightOf(game, atk)).toBe(3);
  });

  it("does not trigger for a friendly attacker", () => {
    const game = makeGame(
      {
        p1: { legend: ahri.id, base: [attacker.id], mainDeck: [filler.id] },
        p2: { base: [defender.id], mainDeck: [filler.id] },
      },
      defs,
    );
    const atk = namedIn(game, "p1", "base", attacker.id)[0]!;
    const defId = namedIn(game, "p2", "base", defender.id)[0]!;
    const field = game.state.battlefields[0]!.card;
    game.edit((draft) => {
      moveCard(draft, defId, { zone: "battlefield", battlefield: 0, slot: "units" });
      draft.battlefields[0]!.controller = "p1";
    });
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [atk],
      destination: { kind: "battlefield", id: field },
    });
    resolveAll(game);
    expect(mightOf(game, atk)).toBe(3);
  });
});
