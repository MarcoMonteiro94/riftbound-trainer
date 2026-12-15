import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  answer,
  attack,
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
  settle,
} from "../lot-317/helpers";

const card = free("Loyal Pup");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(card, sergeant, gust);

function staged() {
  const game = makeGame(
    {
      p1: { base: [sergeant.id] },
      p2: { base: [card.id, sergeant.id], mainDeck: Array<string>(4).fill(gust.id) },
    },
    defs,
  );
  const [attacker] = namedIn(game, "p1", "base", sergeant.id);
  const [defender] = namedIn(game, "p2", "base", sergeant.id);
  const [pup] = namedIn(game, "p2", "base", card.id);
  placeAt(game, 0, "p2", [defender!]);
  return { game, attacker: attacker!, defender: defender!, pup: pup! };
}

describe("Loyal Pup: When you defend at a battlefield, you may move me there.", () => {
  it("is registered with the defend trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Loyal Pup")).toBe(true);
    expect(CARD_SCRIPTS["Loyal Pup"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "combatStarted", player: "opponent" },
      effect: { kind: "may" },
    });
  });

  it("accepted, moves Loyal Pup from Base to the defended battlefield", () => {
    const { game, attacker, pup } = staged();
    attack(game, [attacker]);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p2" });
    answer(game, true);
    resolveAll(game);
    expect(game.state.battlefields[0]!.units).toContain(pup);
    expect(game.state.players.p2.base).not.toContain(pup);
  });

  it("declined, Loyal Pup stays in Base", () => {
    const { game, attacker, pup } = staged();
    attack(game, [attacker]);
    settle(game);
    answer(game, false);
    resolveAll(game);
    expect(game.state.players.p2.base).toContain(pup);
    expect(game.state.battlefields[0]!.units).not.toContain(pup);
  });

  it("does not trigger when its controller attacks", () => {
    const game = makeGame(
      {
        p1: { base: [card.id, sergeant.id], mainDeck: Array<string>(4).fill(gust.id) },
        p2: { base: [sergeant.id], mainDeck: Array<string>(4).fill(gust.id) },
      },
      defs,
    );
    const [attacker] = namedIn(game, "p1", "base", sergeant.id);
    const [enemyDefender] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [enemyDefender!]);
    attack(game, [attacker!]);
    settle(game);
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
  });
});
