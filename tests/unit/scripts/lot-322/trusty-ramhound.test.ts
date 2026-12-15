import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, type CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, placeAt, type Game } from "./helpers";

const hound = free("Trusty Ramhound");
const poro = free("Daring Poro");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(hound, poro, sergeant);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: CardInstanceId) => getMight(game.state, game.defs, id, providers);

describe("Trusty Ramhound: While you have another unit here, I have +1 Might.", () => {
  it("is registered with the conditional passive", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Trusty Ramhound")).toBe(true);
    expect(CARD_SCRIPTS["Trusty Ramhound"]!.abilities[0]).toMatchObject({
      kind: "passive",
      condition: { kind: "count", compare: { op: "gte", value: 1 } },
      effects: [{ affects: "self", op: { kind: "modifyMight", amount: 1 } }],
    });
  });

  it("has +1 Might while another friendly unit is at its Location, and loses it when alone", () => {
    const game = makeGame(
      { p1: { base: [hound.id], hand: [poro.id] }, p2: { base: [sergeant.id] } },
      defs,
    );
    const [houndId] = namedIn(game, "p1", "base", hound.id);
    const [friendly] = namedIn(game, "p1", "hand", poro.id);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    expect(mightOf(game, houndId!)).toBe(2);

    game.edit((draft) => {
      draft.players.p1.hand = draft.players.p1.hand.filter((id) => id !== friendly!);
      draft.players.p1.base.push(friendly!);
    });
    expect(mightOf(game, houndId!)).toBe(3);

    placeAt(game, 0, "p1", [houndId!, friendly!]);
    expect(mightOf(game, houndId!)).toBe(3);

    placeAt(game, 1, "p2", [enemy!]);
    expect(mightOf(game, houndId!)).toBe(3);

    game.edit((draft) => {
      draft.battlefields[0]!.units = draft.battlefields[0]!.units.filter((id) => id !== friendly!);
      draft.players.p1.trash.push(friendly!);
    });
    expect(mightOf(game, houndId!)).toBe(2);
  });

  it("does not count an enemy unit here as another friendly unit", () => {
    const game = makeGame({ p1: { base: [hound.id] }, p2: { base: [sergeant.id] } }, defs);
    const [houndId] = namedIn(game, "p1", "base", hound.id);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p1", [houndId!]);
    placeAt(game, 0, "p2", [enemy!]);
    game.edit((draft) => {
      draft.battlefields[0]!.units = [houndId!, enemy!];
    });
    expect(mightOf(game, houndId!)).toBe(2);
  });
});
