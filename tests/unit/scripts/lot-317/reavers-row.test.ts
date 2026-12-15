import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  answer,
  attack,
  becomeField,
  defsOf,
  free,
  makeGame,
  namedIn,
  optionsOf,
  placeAt,
  resolveAll,
  settle,
} from "./helpers";

const row = free("Reaver's Row");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(row, sergeant, gust);

function staged() {
  const game = makeGame(
    {
      p1: { base: [sergeant.id] },
      p2: { base: [sergeant.id, sergeant.id], mainDeck: Array<string>(6).fill(gust.id) },
    },
    defs,
  );
  becomeField(game, 0, "Reaver's Row", "p2");
  const [defender, other] = namedIn(game, "p2", "base", sergeant.id);
  placeAt(game, 0, "p2", [defender!]);
  const [attacker] = namedIn(game, "p1", "base", sergeant.id);
  return { game, attacker: attacker!, defender: defender!, other: other! };
}

describe("Reaver's Row: When you defend here, you may move a friendly unit here to base.", () => {
  it("is registered with the defend trigger and may move", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Reaver's Row")).toBe(true);
    expect(CARD_SCRIPTS["Reaver's Row"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "combatStarted", role: "defender", player: "opponent", here: true },
      effect: { kind: "may" },
    });
  });

  it("accepted, moves the chosen friendly unit here to its base", () => {
    const { game, attacker, defender } = staged();
    attack(game, [attacker]);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p2" });
    answer(game, true);
    resolveAll(game);
    expect(game.state.battlefields[0]!.units).toContain(attacker);
    expect(game.state.players.p2.base).toContain(defender);
    expect(game.state.battlefields[0]!.units).not.toContain(defender);
  });

  it("declined, nothing moves", () => {
    const { game, attacker, defender } = staged();
    attack(game, [attacker]);
    settle(game);
    answer(game, false);
    resolveAll(game);
    expect(game.state.battlefields[0]!.units).toContain(defender);
    expect(game.state.players.p2.base).not.toContain(defender);
  });

  it("offers only friendly units here, not the enemy attacker nor a unit in base", () => {
    const game = makeGame(
      {
        p1: { base: [sergeant.id] },
        p2: { base: [sergeant.id, sergeant.id], mainDeck: Array<string>(6).fill(gust.id) },
      },
      defs,
    );
    becomeField(game, 0, "Reaver's Row", "p2");
    const [d1, d2] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [d1!, d2!]);
    const [attacker] = namedIn(game, "p1", "base", sergeant.id);
    attack(game, [attacker!]);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p2" });
    expect([...optionsOf(game)].sort()).toEqual([d1!, d2!].sort());
    game.decide([d1!]);
    settle(game);
    answer(game, true);
    resolveAll(game);
    expect(game.state.players.p2.base).toContain(d1);
  });
});
