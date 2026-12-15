import { describe, expect, it } from "vitest";
import { hashState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  EXECUTE_SCRIPT,
  defsOf,
  execute,
  free,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
  type Game,
} from "../lot-315/helpers";

const kog = free("Kog'Maw - Caustic");
const poro = free("Daring Poro");
const soldier = free("Bandle Soldier");
const kill = execute();
const defs = defsOf(kog, poro, soldier, kill);

function killWith(game: Game, target: string) {
  game.play(kill.id);
  game.decide([target]);
  resolveAll(game);
}

describe("Kog'Maw - Caustic: [Deathknell] — Deal 4 to all units at my battlefield.", () => {
  it("is registered with the Deathknell keyword effect", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Kog'Maw - Caustic")).toBe(true);
    expect(CARD_SCRIPTS["Kog'Maw - Caustic"]!.keywords?.[0]).toMatchObject({
      id: "deathknell",
      ability: {
        kind: "triggered",
        effect: {
          kind: "deal",
          target: { type: "unit", location: "hereBattlefield" },
          amount: 4,
        },
      },
    });
  });

  it("deals 4 to all units at the battlefield where it died, and not elsewhere", () => {
    const game = makeGame(
      {
        p1: { base: [kog.id, poro.id], hand: [kill.id] },
        p2: { base: [poro.id, soldier.id, poro.id] },
      },
      defs,
      [EXECUTE_SCRIPT],
    );
    const [kogId] = namedIn(game, "p1", "base", kog.id);
    const [friendly] = namedIn(game, "p1", "base", poro.id);
    const [enemy, away] = namedIn(game, "p2", "base", poro.id);
    const [big] = namedIn(game, "p2", "base", soldier.id);
    placeAt(game, 0, "p1", [kogId!, friendly!, enemy!]);
    placeAt(game, 0, "p1", [big!]);
    placeAt(game, 1, "p2", [away!]);
    killWith(game, kogId!);
    expect(namedIn(game, "p1", "trash", kog.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "trash", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "trash", soldier.id)).toHaveLength(0);
    expect(game.state.cards[big!]!.damage).toBe(4);
    expect(game.state.cards[away!]!.damage).toBe(0);
    expect(game.state.battlefields[1]!.units).toEqual([away!]);
  });

  it("deals nothing when it dies in a Base (there is no battlefield there)", () => {
    const game = makeGame({ p1: { base: [kog.id, poro.id], hand: [kill.id] } }, defs, [
      EXECUTE_SCRIPT,
    ]);
    const [kogId] = namedIn(game, "p1", "base", kog.id);
    const [friendly] = namedIn(game, "p1", "base", poro.id);
    killWith(game, kogId!);
    expect(namedIn(game, "p1", "trash", kog.id)).toHaveLength(1);
    expect(game.state.cards[friendly!]).toBeDefined();
    expect(game.state.cards[friendly!]!.damage).toBe(0);
    expect(game.state.players.p1.base).toContain(friendly!);
  });

  it("replays deterministically", () => {
    const run = () => {
      const game = makeGame(
        { p1: { base: [kog.id, poro.id], hand: [kill.id] }, p2: { base: [poro.id] } },
        defs,
        [EXECUTE_SCRIPT],
      );
      const [kogId] = namedIn(game, "p1", "base", kog.id);
      const [friendly] = namedIn(game, "p1", "base", poro.id);
      const [enemy] = namedIn(game, "p2", "base", poro.id);
      placeAt(game, 0, "p1", [kogId!, friendly!, enemy!]);
      killWith(game, kogId!);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
