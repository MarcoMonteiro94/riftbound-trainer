import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  attack,
  becomeField,
  defsOf,
  driveWith,
  free,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
  type Game,
} from "./helpers";

const vortex = free("Mystic Vortex");
const reaction = free("Disposal Order");
const action = free("Incinerate");
const unit = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(vortex, reaction, action, unit, gust);

function stage(where: "showdown" | "elsewhere" | "none") {
  const game = makeGame(
    {
      p1: {
        hand: [reaction.id, action.id],
        base: [unit.id],
        mainDeck: Array<string>(4).fill(gust.id),
      },
      p2: { base: [unit.id], mainDeck: Array<string>(4).fill(gust.id) },
    },
    defs,
  );
  becomeField(game, 0, "Mystic Vortex", "p1");
  const [attacker] = namedIn(game, "p1", "base", unit.id);
  const [defender] = namedIn(game, "p2", "base", unit.id);
  if (where === "showdown") {
    placeAt(game, 0, "p2", [defender!]);
    attack(game, [attacker!], 0);
  } else if (where === "elsewhere") {
    placeAt(game, 1, "p2", [defender!]);
    attack(game, [attacker!], 1);
  }
  game.edit((draft) => {
    draft.runePools.p1.universal = 1;
  });
  return { game, attacker: attacker!, defender: defender! };
}

function playReaction(game: Game) {
  game.play(reaction.id);
  expect(game.state.pendingDecision).toMatchObject({ kind: "chooseMode", seat: "p1" });
  game.decide(["1"]);
  resolveAll(game);
}

describe("Mystic Vortex: During showdowns here, cards with [Reaction] cost [A] more to play. (Hidden cards have [Reaction].)", () => {
  it("is registered with the showdown-here condition and the universal tax for both players", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Mystic Vortex")).toBe(true);
    expect(CARD_SCRIPTS["Mystic Vortex"]!.abilities[0]).toMatchObject({
      kind: "passive",
      condition: { kind: "source", filter: { type: "battlefield", inShowdown: true } },
      effects: [
        {
          affects: { player: "you" },
          op: {
            kind: "modifyCost",
            onlyCards: {
              zone: "chain",
              anyOf: [{ keyword: "reaction" }, { keyword: "hidden", playedFrom: "facedown" }],
            },
            increase: { power: ["A"] },
          },
        },
        {
          affects: { player: "opponent" },
          op: { kind: "modifyCost", increase: { power: ["A"] } },
        },
      ],
    });
  });

  it("taxes a Reaction spell during a showdown here, and not an Action spell", () => {
    const taxed = stage("showdown");
    playReaction(taxed.game);
    expect(taxed.game.state.runePools.p1.universal).toBe(0);

    const untaxed = stage("showdown");
    untaxed.game.play(action.id);
    driveWith(untaxed.game, (decision) => {
      if (decision.kind === "chooseObjects") {
        const options = decision.options as readonly string[];
        expect(options).toContain(untaxed.attacker);
        return [untaxed.attacker];
      }
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(untaxed.game.state.runePools.p1.universal).toBe(1);
  });

  it("does not tax outside a showdown or at another battlefield", () => {
    const main = stage("none");
    playReaction(main.game);
    expect(main.game.state.runePools.p1.universal).toBe(1);

    const elsewhere = stage("elsewhere");
    playReaction(elsewhere.game);
    expect(elsewhere.game.state.runePools.p1.universal).toBe(1);
  });
});
