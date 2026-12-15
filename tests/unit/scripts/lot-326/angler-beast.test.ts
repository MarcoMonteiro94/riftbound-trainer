import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, placeAt, resolveAll } from "./helpers";

const angler = free("Angler Beast");
const poro = free("Daring Poro");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(angler, poro, sergeant);

describe("Angler Beast: When you play me, return all units with 2 Might or less to their owners' hands.", () => {
  it("is registered with the play trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Angler Beast")).toBe(true);
    expect(CARD_SCRIPTS["Angler Beast"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: { kind: "returnToHand", target: { type: "unit", might: { op: "lte", value: 2 } } },
    });
  });

  it("returns all small friendly and enemy units from Bases and battlefields and leaves bigger units", () => {
    const game = makeGame(
      {
        p1: { hand: [angler.id], base: [poro.id, sergeant.id] },
        p2: { base: [poro.id, sergeant.id] },
      },
      defs,
    );
    const [ownPoro] = namedIn(game, "p1", "base", poro.id);
    const [enemyPoro] = namedIn(game, "p2", "base", poro.id);
    placeAt(game, 0, "p2", [enemyPoro!]);
    game.play(angler.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "hand", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", sergeant.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "base", sergeant.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", angler.id)).toHaveLength(1);
    expect(game.state.cards[ownPoro!]).toBeUndefined();
    expect(game.state.cards[enemyPoro!]).toBeUndefined();
  });
});
