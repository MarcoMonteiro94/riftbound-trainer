import { describe, expect, it } from "vitest";
import { legalIntents } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, driveWith, field, free, makeGame, namedIn, placeAt } from "./helpers";

const drake = free("Ocean Drake");
const poro = free("Daring Poro");
const dune = free("Dune Drake");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(drake, poro, dune, sergeant);

function playMay(answerYes: boolean, choose?: string) {
  const game = makeGame(
    {
      p1: { hand: [drake.id], base: [poro.id] },
      p2: { base: [dune.id, sergeant.id] },
    },
    defs,
  );
  const [own] = namedIn(game, "p1", "base", poro.id);
  const [dragon] = namedIn(game, "p2", "base", dune.id);
  const [other] = namedIn(game, "p2", "base", sergeant.id);
  placeAt(game, 0, "p2", [dragon!, other!]);
  game.play(drake.id);
  driveWith(game, (decision) => {
    if (decision.kind === "chooseObjects") {
      const offered = decision.options as readonly string[];
      expect(offered).not.toContain(dragon!);
      expect(offered).toContain(other!);
      const pick = choose ?? other!;
      expect(offered).toContain(pick);
      return [pick];
    }
    if (decision.kind === "yesNo") return answerYes;
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
  return { game, own: own!, dragon: dragon!, other: other! };
}

describe("Ocean Drake: You may play me to an open battlefield. When you play me, you may return a non-Dragon unit to its owner's hand.", () => {
  it("is registered with the open-battlefield permission and the optional bounce trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Ocean Drake")).toBe(true);
    expect(CARD_SCRIPTS["Ocean Drake"]!.abilities).toMatchObject([
      { kind: "passive", effects: [{ op: { kind: "permission", openOnly: true } }] },
      { kind: "triggered", trigger: { event: "cardPlayed", filter: { self: true } } },
    ]);
  });

  it("is offered the Base and every open battlefield", () => {
    const game = makeGame({ p1: { hand: [drake.id] } }, defs);
    const locations = legalIntents(game.state, "p1", game.defs)
      .filter((intent) => intent.type === "playCard")
      .map((intent) => intent.location);
    expect(locations).toEqual([
      { kind: "base", seat: "p1" },
      { kind: "battlefield", id: field(game, 0).card },
      { kind: "battlefield", id: field(game, 1).card },
    ]);
  });

  it("may return a non-Dragon unit to its owner's hand, offering only non-Dragons", () => {
    const { game, own } = playMay(true);
    expect(namedIn(game, "p2", "hand", sergeant.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "base", sergeant.id)).toHaveLength(0);
    expect(namedIn(game, "p1", "base", poro.id)).toContain(own);
  });

  it("may be declined and leaves every unit in play", () => {
    const { game, own, other } = playMay(false);
    expect(namedIn(game, "p1", "base", poro.id)).toContain(own);
    expect(game.state.battlefields[0]!.units).toContain(other);
    expect(namedIn(game, "p2", "hand", sergeant.id)).toHaveLength(0);
  });
});
