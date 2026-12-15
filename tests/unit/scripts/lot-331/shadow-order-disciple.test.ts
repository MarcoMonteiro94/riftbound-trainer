import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  answer,
  defsOf,
  field,
  free,
  makeGame,
  namedIn,
  resolveAll,
  settle,
  type Game,
} from "./helpers";

const disciple = free("Shadow Order Disciple");
const gust = free("Gust");
const defs = defsOf(disciple, gust);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

function move(acceptBurn: boolean) {
  const game = makeGame(
    {
      p1: { base: [disciple.id], mainDeck: [gust.id, gust.id, gust.id] },
      p2: { mainDeck: [gust.id, gust.id] },
    },
    defs,
  );
  const [unit] = namedIn(game, "p1", "base", disciple.id);
  const top = game.state.players.p1.mainDeck[0]!;
  game.apply({
    type: "standardMove",
    seat: "p1",
    unitIds: [unit!],
    destination: { kind: "battlefield", id: field(game, 0).card },
  });
  settle(game);
  expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
  answer(game, acceptBurn);
  resolveAll(game);
  return { game, unit: unit!, top };
}

describe("Shadow Order Disciple: When I move, you may [Burn 1] to give me +1 Might this turn.", () => {
  it("is registered with the move trigger, the may-burn and the if-you-did buff", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Shadow Order Disciple")).toBe(true);
    expect(CARD_SCRIPTS["Shadow Order Disciple"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "unitMoved", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [{ kind: "may", step: { kind: "burn", amount: 1 } }, { kind: "ifYouDid" }],
      },
    });
  });

  it("burns the top card and gives +1 Might this turn when accepted", () => {
    const { game, unit } = move(true);
    expect(game.state.players.p1.trash).toHaveLength(1);
    expect(game.state.cards[game.state.players.p1.trash[0]!]!.defId).toBe(gust.id);
    expect(game.state.players.p1.mainDeck).toHaveLength(2);
    expect(mightOf(game, unit)).toBe(3);
  });

  it("does not burn or grow when declined", () => {
    const { game, unit, top } = move(false);
    expect(game.state.players.p1.trash).not.toContain(top);
    expect(game.state.players.p1.mainDeck).toHaveLength(3);
    expect(mightOf(game, unit)).toBe(2);
  });
});
