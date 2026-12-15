import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, keywordsOf } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { becomeField, defsOf, drive, free, makeGame, namedIn, placeAt, settle } from "./helpers";

const trevor = free("Trevor Snoozebottom");
const gust = free("Gust");
const field = free("Vanguard Sergeant");
const defs = defsOf(trevor, gust, field);
const providers = DEFAULT_RULES.effectProviders;

describe("Trevor Snoozebottom: [Shield]. When I hold, play a ready 3 Might Sprite token with [Temporary] here.", () => {
  it("is registered with Shield and the hold token trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Trevor Snoozebottom")).toBe(true);
    expect(CARD_SCRIPTS["Trevor Snoozebottom"]!.keywords).toEqual([{ id: "shield" }]);
    expect(CARD_SCRIPTS["Trevor Snoozebottom"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "scored", method: "hold", filter: { self: true } },
      effect: {
        kind: "playToken",
        token: "Sprite",
        count: 1,
        location: "here",
        exhausted: false,
        keywords: [{ id: "temporary" }],
      },
    });
  });

  it("plays a ready 3 Might Sprite token with Temporary at its battlefield when it holds", () => {
    const game = makeGame(
      {
        p1: { base: [trevor.id], mainDeck: Array<string>(6).fill(gust.id) },
        p2: { mainDeck: Array<string>(6).fill(gust.id) },
      },
      defs,
    );
    const [self] = namedIn(game, "p1", "base", trevor.id);
    becomeField(game, 0, "Vanguard Sergeant", "p1");
    placeAt(game, 0, "p1", [self!]);
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    game.apply({ type: "endTurn", seat: "p2" });
    drive(game);
    const field = game.state.battlefields[0]!;
    const tokens = field.units.filter((id) => game.state.cards[id]!.defId === "token:Sprite");
    expect(tokens).toHaveLength(1);
    const token = tokens[0]!;
    expect(game.state.cards[token]).toMatchObject({
      token: true,
      controller: "p1",
      exhausted: false,
    });
    expect(getMight(game.state, game.defs, token, providers)).toBe(3);
    expect(keywordsOf(game.state, game.defs, token, providers)).toContainEqual({
      id: "temporary",
    });
    expect(namedIn(game, "p1", "base", "token:Sprite")).toHaveLength(0);
  });
});
