import { describe, expect, it } from "vitest";
import { projectState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  attack,
  becomeField,
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
  type Game,
} from "./helpers";

const conservatory = free("Ravenbloom Conservatory");
const attacker = free("Vanguard Sergeant");
const defender = free("Daring Poro");
const gust = free("Gust");
const poro = free("Daring Poro");
const defs = defsOf(conservatory, attacker, defender, gust, poro);

function defend(deck: readonly string[], index: 0 | 1 = 0): Game {
  const game = makeGame(
    {
      p1: { base: [attacker.id], mainDeck: Array<string>(5).fill(gust.id) },
      p2: { base: [defender.id], mainDeck: deck },
    },
    defs,
  );
  becomeField(game, 0, "Ravenbloom Conservatory", "p2");
  if (index === 1) becomeField(game, 1, "Vanguard Sergeant", "p2");
  const [mine] = namedIn(game, "p1", "base", attacker.id);
  const [theirs] = namedIn(game, "p2", "base", defender.id);
  placeAt(game, index, "p2", [theirs!]);
  attack(game, [mine!], index);
  resolveAll(game);
  return game;
}

describe("Ravenbloom Conservatory: When you defend here, reveal top card; put it in hand if a spell, otherwise recycle.", () => {
  it("is registered with the defend-here trigger and spell condition", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Ravenbloom Conservatory")).toBe(true);
    expect(CARD_SCRIPTS["Ravenbloom Conservatory"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "combatStarted", role: "defender", player: "opponent", here: true },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "reveal", amount: 1, bind: "revealed" },
          {
            kind: "chooseFromLooked",
            from: { bound: "revealed" },
            filter: { type: "spell" },
            count: { exact: 1 },
            bind: "chosen",
          },
          { kind: "moveLooked", to: "hand" },
          { kind: "recycle" },
        ],
      },
    });
  });

  it("puts a revealed spell into the defender's hand", () => {
    const game = defend([gust.id, poro.id, poro.id, gust.id, gust.id]);
    expect(namedIn(game, "p2", "hand", gust.id)).toHaveLength(1);
    expect(game.state.players.p2.mainDeck).toHaveLength(4);
    const view = projectState(game.state, "p1");
    for (const handle of game.state.players.p2.hand) expect(view.cards[handle]).toBeUndefined();
  });

  it("recycles a revealed non-spell", () => {
    const game = defend([poro.id, gust.id, poro.id, gust.id, gust.id]);
    expect(namedIn(game, "p2", "hand", poro.id)).toHaveLength(0);
    expect(game.state.players.p2.mainDeck).toHaveLength(5);
    expect(game.state.cards[game.state.players.p2.mainDeck.at(-1)!]!.defId).toBe(poro.id);
  });

  it("does not trigger when defending at another battlefield", () => {
    const game = defend([gust.id, poro.id, poro.id, gust.id, gust.id], 1);
    expect(namedIn(game, "p2", "hand", gust.id)).toHaveLength(0);
    expect(game.state.players.p2.mainDeck).toHaveLength(5);
  });
});
