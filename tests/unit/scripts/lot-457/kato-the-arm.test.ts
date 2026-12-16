import { describe, expect, it } from "vitest";
import {
  DEFAULT_RULES,
  getMight,
  hashState,
  keywordsOf,
  type CardDefinition,
  type CardInstanceId,
} from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, placeAt, resolveAll, type Game } from "./helpers";

const kato = free("Kato the Arm");
const friend: CardDefinition = {
  id: "friend-2",
  name: "Friend Test",
  type: "unit",
  domains: ["body"],
  energyCost: 0,
  powerCost: [],
  might: 2,
  tags: [],
};
const defs = defsOf(kato, friend);
const providers = DEFAULT_RULES.effectProviders;

const mightOf = (game: Game, id: CardInstanceId) => getMight(game.state, game.defs, id, providers);
const keywordIdsOf = (game: Game, id: CardInstanceId) =>
  keywordsOf(game.state, game.defs, id, providers).map(({ id }) => id);

function moveKatoToBattlefield() {
  const game = makeGame(
    {
      p1: { base: [kato.id, friend.id] },
      p2: { mainDeck: Array<string>(4).fill(friend.id) },
    },
    defs,
  );
  const [katoId] = namedIn(game, "p1", "base", kato.id);
  const [friendId] = namedIn(game, "p1", "base", friend.id);
  // Controlled battlefield: no Showdown, so the Move Trigger resolves cleanly.
  placeAt(game, 0, "p1", []);
  game.apply({
    type: "standardMove",
    seat: "p1",
    unitIds: [katoId!],
    destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
  });
  resolveAll(game);
  return { game, katoId: katoId!, friendId: friendId! };
}

describe("Kato the Arm: [Deflect]. When I move to a battlefield, give another friendly unit my keywords and +Might equal to my Might this turn.", () => {
  it("is registered with Deflect, Weaponmaster and the move trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Kato the Arm")).toBe(true);
    expect(CARD_SCRIPTS["Kato the Arm"]!.keywords).toEqual([
      { id: "deflect" },
      { id: "weaponmaster" },
    ]);
    expect(CARD_SCRIPTS["Kato the Arm"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "unitMoved", filter: { self: true, location: "battlefield" } },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choose", filter: { controller: "friendly", self: false } },
          { kind: "grantKeywordsFrom", from: "self", duration: "thisTurn" },
          { kind: "giveMight", amount: { mightOf: "self" }, duration: "thisTurn" },
        ],
      },
    });
  });

  it("gives another friendly unit Kato's keywords and +3 Might this turn, not himself", () => {
    const { game, katoId, friendId } = moveKatoToBattlefield();
    expect(mightOf(game, friendId)).toBe(5);
    expect(keywordIdsOf(game, friendId).sort()).toEqual(["deflect", "weaponmaster"].sort());
    expect(mightOf(game, katoId)).toBe(3);
    const granted = game.state.effects.filter((effect) => effect.target === friendId);
    expect(granted).toHaveLength(3);
    expect(granted.every((effect) => effect.duration === "thisTurn")).toBe(true);
    expect(granted.filter((effect) => effect.op.kind === "grantKeyword")).toHaveLength(2);
  });

  it("does not boost Kato himself when there is no other friendly unit", () => {
    const game = makeGame({ p1: { base: [kato.id] } }, defs);
    const [katoId] = namedIn(game, "p1", "base", kato.id);
    placeAt(game, 0, "p1", []);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [katoId!],
      destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    resolveAll(game);
    expect(game.state.pendingDecision).toBeNull();
    expect(game.state.chain.items).toHaveLength(0);
    expect(mightOf(game, katoId!)).toBe(3);
  });

  it("does not trigger when Kato moves to base", () => {
    const game = makeGame({ p1: { base: [kato.id, friend.id] } }, defs);
    const [katoId] = namedIn(game, "p1", "base", kato.id);
    const [friendId] = namedIn(game, "p1", "base", friend.id);
    placeAt(game, 0, "p1", [katoId!]);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [katoId!],
      destination: { kind: "base", seat: "p1" },
    });
    resolveAll(game);
    expect(mightOf(game, friendId!)).toBe(2);
    expect(keywordIdsOf(game, friendId!)).toEqual([]);
  });

  it("is deterministic across replays", () => {
    const run = () => hashState(moveKatoToBattlefield().game.state);
    expect(run()).toBe(run());
  });
});
