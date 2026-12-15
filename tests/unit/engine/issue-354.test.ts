import { describe, expect, it } from "vitest";
import {
  HIDDEN_DEF_ID,
  hashState,
  IllegalIntentError,
  moveCard,
  projectState,
  type CardDefinition,
  type CardInstanceId,
  type IntentInput,
} from "@/lib/sim/engine";
import { scenario } from "../scripts/harness";

const card = (
  id: string,
  type: CardDefinition["type"],
  abilities: CardDefinition["abilities"] = [],
): CardDefinition => ({
  id,
  name: id,
  type,
  domains: ["mind"],
  energyCost: 0,
  powerCost: [],
  ...(type === "unit" ? { might: 2 } : {}),
  tags: [],
  abilities,
});

const draw1 = { kind: "draw", amount: 1 } as const;
const recycleGear = card("recycleGear", "gear", [
  {
    id: "draw",
    kind: "activated",
    cost: { recycleFromTrash: { count: 1 } },
    effect: draw1,
  },
]);
const recycleTwoGear = card("recycleTwoGear", "gear", [
  {
    id: "draw",
    kind: "activated",
    cost: { recycleFromTrash: { count: 2 } },
    effect: draw1,
  },
]);
const recycleSpellGear = card("recycleSpellGear", "gear", [
  {
    id: "draw",
    kind: "activated",
    cost: { recycleFromTrash: { count: 1, filter: { type: "spell" } } },
    effect: draw1,
  },
]);
const unit = card("unit", "unit");
const spell = card("spell", "spell");
const filler = card("filler", "unit");

const defs = Object.fromEntries(
  [recycleGear, recycleTwoGear, recycleSpellGear, unit, spell, filler].map((def) => [def.id, def]),
);

type Game = ReturnType<typeof scenario>;

const named = (game: Game, seat: "p1" | "p2", zone: "base" | "hand" | "trash", defId: string) =>
  game.state.players[seat][zone].filter((id) => game.state.cards[id]!.defId === defId);

function toTrash(game: Game, id: CardInstanceId, seat: "p1" | "p2"): CardInstanceId {
  let moved = id;
  game.edit((draft) => {
    moved = moveCard(draft, id, { zone: "trash", seat });
  });
  return moved;
}

function baseGame(defId: string, hand = [unit.id, spell.id]) {
  return scenario(
    {
      p1: {
        base: [defId],
        hand,
        mainDeck: [filler.id, filler.id, filler.id],
      },
      p2: { hand: [unit.id], mainDeck: [filler.id, filler.id] },
    },
    defs,
    [],
  );
}

function activate(game: Game, source: CardInstanceId, abilityId = "draw") {
  return game.apply({ type: "activateAbility", seat: "p1", sourceId: source, abilityId });
}

function rejection(run: () => unknown): IllegalIntentError {
  try {
    run();
  } catch (error) {
    if (error instanceof IllegalIntentError) return error;
    throw error;
  }
  throw new Error("The intent was accepted");
}

describe("#354: recycle N from your trash as an activated-ability cost", () => {
  it("chooses from the payer's trash in step 2 and recycles the chosen card in step 4", () => {
    const game = baseGame(recycleGear.id, [unit.id, spell.id, filler.id]);
    const [source] = named(game, "p1", "base", recycleGear.id);
    const [trashUnitOrig] = named(game, "p1", "hand", unit.id);
    const trashSpellOrig = named(game, "p1", "hand", spell.id)[0]!;
    const [enemyTrashOrig] = named(game, "p2", "hand", unit.id);
    const ownHand = named(game, "p1", "hand", filler.id)[0]!;
    const trashA = toTrash(game, trashUnitOrig!, "p1");
    const trashSpell = toTrash(game, trashSpellOrig, "p1");
    const enemyTrash = toTrash(game, enemyTrashOrig!, "p2");
    const beforeTrash = [...game.state.players.p1.trash];

    activate(game, source!);
    expect(game.state.pendingDecision).toMatchObject({
      kind: "chooseObjects",
      seat: "p1",
      params: { min: 1, max: 1 },
    });
    const decision = game.state.pendingDecision!;
    expect(decision.options).toEqual(beforeTrash);
    expect(decision.options).not.toContain(enemyTrash);
    expect(decision.options).not.toContain(ownHand);
    expect(game.state.chain.items).toHaveLength(0);

    const decided = game.decide([trashSpell]);
    expect(decided.events).toContainEqual({ kind: "recycled", seat: "p1", count: 1 });
    expect(game.state.players.p1.trash).toEqual([trashA]);
    const bottom = game.state.players.p1.mainDeck.at(-1)!;
    expect(game.state.cards[bottom]!.defId).toBe(spell.id);
    expect(game.state.cards[bottom]!.id).not.toBe(trashSpell);
    expect(game.state.chain.items).toHaveLength(1);
    expect(game.state.chain.items[0]!.status).toBe("finalized");
  });

  it("recycles N cards chosen by the player and preserves the choice order", () => {
    const game = baseGame(recycleTwoGear.id, [unit.id, spell.id, filler.id]);
    const [source] = named(game, "p1", "base", recycleTwoGear.id);
    const [unitOrig] = named(game, "p1", "hand", unit.id);
    const [spellOrig] = named(game, "p1", "hand", spell.id);
    const [fillerOrig] = named(game, "p1", "hand", filler.id);
    toTrash(game, unitOrig!, "p1");
    toTrash(game, fillerOrig!, "p1");
    toTrash(game, spellOrig!, "p1");
    const trash = [...game.state.players.p1.trash];
    expect(trash.map((id) => game.state.cards[id]!.defId)).toEqual([unit.id, filler.id, spell.id]);

    activate(game, source!);
    expect(game.state.pendingDecision).toMatchObject({ params: { min: 2, max: 2 } });
    expect(game.state.pendingDecision!.options).toEqual(trash);

    game.decide([trash[2]!, trash[0]!]);
    expect(game.state.players.p1.trash).toEqual([trash[1]]);
    const deck = game.state.players.p1.mainDeck;
    expect(deck.slice(-2).map((id) => game.state.cards[id]!.defId)).toEqual([spell.id, unit.id]);
  });

  it("applies the optional filter to the cards in the trash", () => {
    const game = baseGame(recycleSpellGear.id, [unit.id, spell.id]);
    const [source] = named(game, "p1", "base", recycleSpellGear.id);
    const [unitOrig] = named(game, "p1", "hand", unit.id);
    const spellOrig = named(game, "p1", "hand", spell.id)[0]!;
    const trashUnit = toTrash(game, unitOrig!, "p1");
    toTrash(game, spellOrig, "p1");

    activate(game, source!);
    expect(game.state.pendingDecision).toBeNull();
    expect(game.state.players.p1.trash).toEqual([trashUnit]);
    const bottom = game.state.players.p1.mainDeck.at(-1)!;
    expect(game.state.cards[bottom]!.defId).toBe(spell.id);
    expect(game.state.chain.items).toHaveLength(1);

    const onlyUnits = baseGame(recycleSpellGear.id, [unit.id]);
    const [otherSource] = named(onlyUnits, "p1", "base", recycleSpellGear.id);
    const [otherUnit] = named(onlyUnits, "p1", "hand", unit.id);
    toTrash(onlyUnits, otherUnit!, "p1");
    expect(rejection(() => activate(onlyUnits, otherSource!)).code).toBe("cannot_pay_cost");
  });

  it("rejects a cost with no cards in the trash, and leaves the state untouched", () => {
    const game = baseGame(recycleGear.id, [unit.id]);
    const [source] = named(game, "p1", "base", recycleGear.id);
    const before = hashState(game.state);
    expect(rejection(() => activate(game, source!)).code).toBe("cannot_pay_cost");
    expect(hashState(game.state)).toBe(before);
  });

  it("rejects a choice outside the offered options", () => {
    const game = baseGame(recycleGear.id, [unit.id, spell.id, filler.id]);
    const [source] = named(game, "p1", "base", recycleGear.id);
    const [unitOrig] = named(game, "p1", "hand", unit.id);
    const spellOrig = named(game, "p1", "hand", spell.id)[0]!;
    const [enemyTrashOrig] = named(game, "p2", "hand", unit.id);
    const inHand = named(game, "p1", "hand", filler.id)[0]!;
    toTrash(game, unitOrig!, "p1");
    toTrash(game, spellOrig, "p1");
    const enemyTrash = toTrash(game, enemyTrashOrig!, "p2");

    activate(game, source!);
    const before = hashState(game.state);
    const decision = game.state.pendingDecision!;
    const invalid: IntentInput[] = [
      {
        type: "decide",
        seat: "p1",
        decisionId: decision.id,
        answer: [inHand],
      },
      {
        type: "decide",
        seat: "p1",
        decisionId: decision.id,
        answer: [enemyTrash],
      },
      {
        type: "decide",
        seat: "p1",
        decisionId: decision.id,
        answer: [],
      },
    ];
    for (const intent of invalid) {
      expect(rejection(() => game.apply(intent)).code).toBe("invalid_intent");
      expect(hashState(game.state)).toBe(before);
    }
  });

  it("replays deterministically and keeps the recycled cards hidden in the deck", () => {
    const run = () => {
      const game = baseGame(recycleTwoGear.id, [unit.id, spell.id, filler.id]);
      const [source] = named(game, "p1", "base", recycleTwoGear.id);
      const [first] = named(game, "p1", "hand", unit.id);
      const fillerHand = named(game, "p1", "hand", filler.id)[0]!;
      const second = named(game, "p1", "hand", spell.id)[0]!;
      toTrash(game, first!, "p1");
      toTrash(game, fillerHand, "p1");
      toTrash(game, second, "p1");
      activate(game, source!);
      const options = game.state.pendingDecision!.options as string[];
      const chosen = [options[0]!, options[1]!];
      game.decide(chosen);
      while (game.state.chain.items.length > 0) game.passBoth();
      const opponent = projectState(game.state, "p2");
      const hiddenDeck = opponent.players.p1.mainDeck.map((id) => opponent.cards[id]!.defId);
      expect(hiddenDeck.every((defId) => defId === HIDDEN_DEF_ID)).toBe(true);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
