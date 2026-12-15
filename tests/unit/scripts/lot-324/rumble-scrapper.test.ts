import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, tokenDefinitionId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  becomeField,
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
  settle,
  type Game,
} from "./helpers";

const scrapper = free("Rumble - Scrapper");
const mech = free("Bubble Bot");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(scrapper, mech, sergeant, gust);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);
const mechTokenId = tokenDefinitionId("Mech");

describe("Rumble - Scrapper: Your Mechs have +1 Might (including me). When I hold, play a 3 Might Mech unit token to your base.", () => {
  it("is registered with the Mech Might passive and the hold token trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Rumble - Scrapper")).toBe(true);
    expect(CARD_SCRIPTS["Rumble - Scrapper"]!.abilities).toMatchObject([
      {
        kind: "passive",
        effects: [
          {
            affects: { type: "unit", controller: "friendly", tags: ["Mech"] },
            op: { kind: "modifyMight", amount: 1 },
          },
        ],
      },
      {
        kind: "triggered",
        trigger: { event: "scored", method: "hold", filter: { self: true } },
        effect: { kind: "playToken", token: "Mech", count: 1, location: "base" },
      },
    ]);
  });

  it("gives +1 Might to your Mechs, including itself, not other units nor enemy Mechs", () => {
    const game = makeGame(
      {
        p1: { base: [scrapper.id, mech.id, sergeant.id] },
        p2: { base: [mech.id] },
      },
      defs,
    );
    const [self] = namedIn(game, "p1", "base", scrapper.id);
    const [friendlyMech] = namedIn(game, "p1", "base", mech.id);
    const [nonMech] = namedIn(game, "p1", "base", sergeant.id);
    const [enemyMech] = namedIn(game, "p2", "base", mech.id);
    expect(mightOf(game, self!)).toBe(5);
    expect(mightOf(game, friendlyMech!)).toBe(4);
    expect(mightOf(game, nonMech!)).toBe(4);
    expect(mightOf(game, enemyMech!)).toBe(3);
  });

  it("playing a 3 Might Mech token to your base when it holds", () => {
    const game = makeGame(
      {
        p1: {
          base: [sergeant.id],
          hand: [scrapper.id],
          mainDeck: Array<string>(8).fill(gust.id),
        },
        p2: { mainDeck: Array<string>(8).fill(gust.id) },
      },
      defs,
    );
    game.edit((draft) => {
      draft.runePools.p1.energy = 5;
      draft.runePools.p1.power.mind = 1;
    });
    game.play(scrapper.id);
    resolveAll(game);
    const [scrapperId] = namedIn(game, "p1", "base", scrapper.id);
    becomeField(game, 0, "Vanguard Sergeant", "p1");
    placeAt(game, 0, "p1", [scrapperId!]);
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    game.apply({ type: "endTurn", seat: "p2" });
    settle(game);
    resolveAll(game);
    expect(namedIn(game, "p1", "base", mechTokenId)).toHaveLength(1);
    const [token] = namedIn(game, "p1", "base", mechTokenId);
    expect(game.defs[mechTokenId]!.might).toBe(3);
    expect(mightOf(game, token!)).toBe(4);
  });
});
