import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  free,
  makeGame,
  namedIn,
  optionsOf,
  rejectionOf,
  resolveAll,
  rune,
  toTrash,
  type Game,
} from "./helpers";

const rig = free("Assembly Rig");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(rig, sergeant, gust, rune);

const mechs = (game: Game, seat: "p1" | "p2") => namedIn(game, seat, "base", "token:Mech");

function activate(game: Game, source: string) {
  return game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: source as never,
    abilityId: "recyclePlayMech",
  });
}

describe("Assembly Rig: [1][fury], Recycle a unit from your trash, [E]: Play a 3 Might Mech token to base.", () => {
  it("is registered with the full cost and the Mech token effect", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Assembly Rig")).toBe(true);
    expect(CARD_SCRIPTS["Assembly Rig"]!.abilities[0]).toMatchObject({
      kind: "activated",
      cost: {
        energy: 1,
        power: ["fury"],
        exhaustSelf: true,
        recycleFromTrash: { count: 1, filter: { type: "unit" } },
      },
      effect: { kind: "playToken", token: "Mech", count: 1, location: "base" },
    });
  });

  it("pays the cost, recycles a unit (not a spell) from trash and plays a 3 Might Mech", () => {
    const game = makeGame(
      {
        p1: {
          base: [rig.id],
          hand: [sergeant.id, gust.id],
          mainDeck: Array<string>(4).fill(gust.id),
        },
      },
      defs,
    );
    const [source] = namedIn(game, "p1", "base", rig.id);
    const [unit] = namedIn(game, "p1", "hand", sergeant.id);
    const [spell] = namedIn(game, "p1", "hand", gust.id);
    toTrash(game, unit!, "p1");
    toTrash(game, spell!, "p1");
    game.edit((draft) => {
      draft.runePools.p1.energy = 1;
      draft.runePools.p1.power.fury = 1;
    });
    activate(game, source!);
    if (game.state.pendingDecision?.kind === "chooseObjects") {
      expect(optionsOf(game).map((id) => game.state.cards[id]!.defId)).toEqual([sergeant.id]);
      game.decide(optionsOf(game));
    }
    resolveAll(game);
    expect(game.state.cards[source!]!.exhausted).toBe(true);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.power.fury ?? 0).toBe(0);
    expect(namedIn(game, "p1", "trash", sergeant.id)).toHaveLength(0);
    expect(namedIn(game, "p1", "trash", gust.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "mainDeck", sergeant.id)).toHaveLength(1);
    const tokens = mechs(game, "p1");
    expect(tokens).toHaveLength(1);
    expect(game.defs[game.state.cards[tokens[0]!]!.defId]).toMatchObject({
      might: 3,
      tags: ["Mech"],
    });
    expect(mechs(game, "p2")).toHaveLength(0);
  });

  it("rejects when there is no unit in the trash or the Energy/Power is missing", () => {
    const noUnit = makeGame({ p1: { base: [rig.id], hand: [gust.id] } }, defs);
    const [source] = namedIn(noUnit, "p1", "base", rig.id);
    const [spell] = namedIn(noUnit, "p1", "hand", gust.id);
    toTrash(noUnit, spell!, "p1");
    noUnit.edit((draft) => {
      draft.runePools.p1.energy = 1;
      draft.runePools.p1.power.fury = 1;
    });
    expect(rejectionOf(() => activate(noUnit, source!)).code).toBe("cannot_pay_cost");

    const noMana = makeGame({ p1: { base: [rig.id], hand: [sergeant.id] } }, defs);
    const [source2] = namedIn(noMana, "p1", "base", rig.id);
    const [unit] = namedIn(noMana, "p1", "hand", sergeant.id);
    toTrash(noMana, unit!, "p1");
    expect(rejectionOf(() => activate(noMana, source2!)).code).toBe("cannot_pay_cost");
  });
});
