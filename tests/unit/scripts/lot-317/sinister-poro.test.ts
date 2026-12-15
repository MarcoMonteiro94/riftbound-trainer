import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  attack,
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
  rune,
  settle,
} from "./helpers";

const poro = free("Sinister Poro");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(poro, sergeant, gust, rune);

function combat(p1Runes = 1) {
  const game = makeGame(
    {
      p1: { base: [poro.id], runes: Array<string>(p1Runes).fill(rune.id) },
      p2: { base: [sergeant.id, sergeant.id], mainDeck: Array<string>(4).fill(gust.id) },
    },
    defs,
  );
  const [attacker] = namedIn(game, "p1", "base", poro.id);
  const [here, away] = namedIn(game, "p2", "base", sergeant.id);
  placeAt(game, 0, "p2", [here!]);
  attack(game, [attacker!]);
  return { game, attacker: attacker!, here: here!, away: away! };
}

describe("Sinister Poro: When I attack, you may pay 1 to move an enemy unit here to its base.", () => {
  it("is registered with the optional attack trigger and energy cost", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Sinister Poro")).toBe(true);
    expect(CARD_SCRIPTS["Sinister Poro"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "combatStarted", role: "attacker", filter: { self: true } },
      optional: true,
      cost: { energy: 1 },
    });
  });

  it("paid, moves an enemy unit here to its base, never one elsewhere", () => {
    const { game, attacker, here, away } = combat();
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    const [runeId] = namedIn(game, "p1", "base", rune.id);
    game.decide(true, { payWith: [{ runeId: runeId!, ability: "exhaust" }] });
    resolveAll(game);
    expect(namedIn(game, "p2", "base", sergeant.id)).toEqual(
      expect.arrayContaining([here!, away!]),
    );
    expect(game.state.battlefields[0]!.units).toContain(attacker);
    expect(game.state.battlefields[0]!.units).not.toContain(here);
    expect(game.state.cards[runeId!]!.exhausted).toBe(true);
  });

  it("declined, the enemy unit stays and the rune is not spent", () => {
    const { game, here } = combat();
    settle(game);
    game.decide(false);
    resolveAll(game);
    expect(game.state.battlefields[0]!.units).toContain(here);
    const [runeId] = namedIn(game, "p1", "base", rune.id);
    expect(game.state.cards[runeId!]!.exhausted).toBe(false);
  });

  it("without Energy, only declining is offered and the enemy stays", () => {
    const { game, here } = combat(0);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({
      kind: "yesNo",
      seat: "p1",
      options: [false],
    });
    game.decide(false);
    resolveAll(game);
    expect(game.state.battlefields[0]!.units).toContain(here);
  });

  it("does not trigger when it defends", () => {
    const game = makeGame({ p1: { base: [sergeant.id] }, p2: { base: [poro.id] } }, defs);
    const [attacker] = namedIn(game, "p1", "base", sergeant.id);
    const [defender] = namedIn(game, "p2", "base", poro.id);
    placeAt(game, 0, "p2", [defender!]);
    attack(game, [attacker!]);
    settle(game);
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
  });
});
