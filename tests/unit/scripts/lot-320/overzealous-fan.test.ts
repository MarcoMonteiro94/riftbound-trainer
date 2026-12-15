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

const card = free("Overzealous Fan");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(card, sergeant, gust);

function staged() {
  const game = makeGame(
    {
      p1: { base: [sergeant.id, sergeant.id] },
      p2: { base: [card.id], mainDeck: Array<string>(4).fill(gust.id) },
    },
    defs,
  );
  const [attacker, otherAttacker] = namedIn(game, "p1", "base", sergeant.id);
  const [fan] = namedIn(game, "p2", "base", card.id);
  placeAt(game, 0, "p2", [fan!]);
  return { game, attacker: attacker!, otherAttacker: otherAttacker!, fan: fan! };
}

describe("Overzealous Fan: When I defend, you may kill me to move an attacking unit to its base.", () => {
  it("is registered with the optional defend trigger and killSelf cost", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Overzealous Fan")).toBe(true);
    expect(CARD_SCRIPTS["Overzealous Fan"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "combatStarted", role: "defender", filter: { self: true } },
      optional: true,
      cost: { killSelf: true },
    });
  });

  it("accepted, kills itself and moves the attacking unit to its Base", () => {
    const { game, attacker, fan } = staged();
    attack(game, [attacker]);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p2" });
    answer(game, true);
    resolveAll(game);
    expect(namedIn(game, "p2", "trash", card.id)).toHaveLength(1);
    expect(game.state.cards[fan]).toBeUndefined();
    expect(game.state.players.p1.base).toContain(attacker);
    expect(game.state.battlefields[0]!.units).not.toContain(attacker);
  });

  it("declined, it stays and the attacker remains at the battlefield", () => {
    const { game, attacker, fan } = staged();
    attack(game, [attacker]);
    settle(game);
    answer(game, false);
    resolveAll(game);
    expect(game.state.cards[fan]!.defId).toBe(card.id);
    expect(game.state.battlefields[0]!.units).toContain(fan);
    expect(game.state.battlefields[0]!.units).toContain(attacker);
  });

  it("does not trigger when it attacks", () => {
    const game = makeGame(
      {
        p1: { base: [card.id], mainDeck: Array<string>(4).fill(gust.id) },
        p2: { base: [sergeant.id], mainDeck: Array<string>(4).fill(gust.id) },
      },
      defs,
    );
    const [fan] = namedIn(game, "p1", "base", card.id);
    const [defender] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [defender!]);
    attack(game, [fan!]);
    settle(game);
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
  });

  it("requires an attacking unit in combat to resolve its targets", () => {
    const { game, attacker } = staged();
    attack(game, [attacker]);
    settle(game);
    answer(game, true);
    resolveAll(game);
    expect(game.state.players.p1.base).toContain(attacker);
  });
});
