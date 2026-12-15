import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  rejectionOf,
  resolveAll,
  type Game,
} from "./helpers";

const money = free("Blood Money");
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const defs = defsOf(money, sergeant, poro);

const goldTokens = (game: Game, seat: "p1" | "p2") => namedIn(game, seat, "base", "token:Gold");

describe("Blood Money: Kill a unit at a battlefield with 2 Might or less.", () => {
  it("is registered with the action timing and the battlefield Might filter", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Blood Money")).toBe(true);
    expect(CARD_SCRIPTS["Blood Money"]!.effect).toMatchObject({
      kind: "sequence",
    });
    expect(
      (CARD_SCRIPTS["Blood Money"]!.effect as unknown as { steps: unknown[] }).steps[0],
    ).toMatchObject({
      kind: "choose",
      filter: { type: "unit", location: "battlefield", might: { op: "lte", value: 2 } },
      count: { exact: 1 },
    });
  });

  it("kills an enemy unit and plays one exhausted Gold token", () => {
    const game = makeGame({ p1: { hand: [money.id] }, p2: { base: [poro.id] } }, defs);
    const [enemy] = namedIn(game, "p2", "base", poro.id);
    placeAt(game, 0, "p2", [enemy!]);
    game.play(money.id);
    resolveAll(game);
    expect(namedIn(game, "p2", "trash", poro.id)).toHaveLength(1);
    const gold = goldTokens(game, "p1");
    expect(gold).toHaveLength(1);
    expect(game.state.cards[gold[0]!]).toMatchObject({ token: true, exhausted: true });
    expect(goldTokens(game, "p2")).toHaveLength(0);
  });

  it("kills a friendly unit and plays two exhausted Gold tokens", () => {
    const game = makeGame({ p1: { hand: [money.id], base: [poro.id] } }, defs);
    const [friendly] = namedIn(game, "p1", "base", poro.id);
    placeAt(game, 0, "p1", [friendly!]);
    game.play(money.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "trash", poro.id)).toHaveLength(1);
    const gold = goldTokens(game, "p1");
    expect(gold).toHaveLength(2);
    for (const token of gold) {
      expect(game.state.cards[token]).toMatchObject({ token: true, exhausted: true });
    }
  });

  it("rejects targets outside a battlefield or with more than 2 Might", () => {
    const inBase = makeGame({ p1: { hand: [money.id] }, p2: { base: [poro.id] } }, defs);
    expect(rejectionOf(() => inBase.play(money.id)).code).toBe("no_legal_targets");

    const tooBig = makeGame({ p1: { hand: [money.id] }, p2: { base: [sergeant.id] } }, defs);
    const [big] = namedIn(tooBig, "p2", "base", sergeant.id);
    placeAt(tooBig, 0, "p2", [big!]);
    expect(rejectionOf(() => tooBig.play(money.id)).code).toBe("no_legal_targets");
  });
});
