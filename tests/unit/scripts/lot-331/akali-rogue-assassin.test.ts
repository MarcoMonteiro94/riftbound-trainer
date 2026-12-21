import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { field, free, makeGame, namedIn, rejectionOf, resolveAll, type Game } from "./helpers";

const akali = free("Akali - Rogue Assassin");
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const defs = { ...Object.fromEntries([akali, sergeant, poro].map((c) => [c.id, c])) };

function activate(game: Game, legendId: string) {
  return game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: legendId,
    abilityId: "moveFromShowdown",
  });
}

function inShowdown(empowered: boolean) {
  const game = makeGame(
    {
      p1: { legend: akali.id, base: [sergeant.id] },
      p2: { base: [poro.id] },
    },
    defs,
  );
  const [ally] = namedIn(game, "p1", "base", sergeant.id);
  const [enemy] = namedIn(game, "p2", "base", poro.id);
  const [legend] = namedIn(game, "p1", "legendZone", akali.id);
  game.edit((draft) => {
    draft.battlefields[0]!.units.push(enemy!);
    draft.players.p2.base = draft.players.p2.base.filter((id) => id !== enemy);
    draft.battlefields[0]!.controller = "p2";
    draft.cards[draft.battlefields[0]!.card]!.controller = "p2";
  });
  game.apply({
    type: "standardMove",
    seat: "p1",
    unitIds: [ally!],
    destination: { kind: "battlefield", id: field(game, 0).card },
  });
  expect(game.state.showdown).not.toBeNull();
  game.edit((draft) => {
    draft.cards[ally!]!.exhausted = true;
    draft.chain.priority = "p1";
    if (empowered) draft.cards[legend!]!.empowered = true;
  });
  return { game, ally: ally!, enemy: enemy!, legend: legend! };
}

describe("Akali - Rogue Assassin", () => {
  it("is registered with Empower [3][A] and the Action move-from-showdown ability", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Akali - Rogue Assassin")).toBe(true);
    expect(CARD_SCRIPTS["Akali - Rogue Assassin"]!.keywords).toEqual([
      { id: "empower", value: { energy: 3, power: ["A"] } },
    ]);
    expect(CARD_SCRIPTS["Akali - Rogue Assassin"]!.abilities[0]).toMatchObject({
      kind: "activated",
      keywords: [{ id: "action" }],
      cost: { exhaustSelf: true },
    });
  });

  it("moves the friendly unit in the showdown to base and readies it while Empowered", () => {
    const { game, ally, legend } = inShowdown(true);
    activate(game, legend);
    resolveAll(game);
    expect(namedIn(game, "p1", "base", sergeant.id)).toContain(ally);
    expect(game.state.cards[ally]!.exhausted).toBe(false);
    expect(game.state.cards[legend]!.exhausted).toBe(true);
  });

  it("moves but does not ready it while not Empowered", () => {
    const { game, ally, legend } = inShowdown(false);
    activate(game, legend);
    resolveAll(game);
    expect(namedIn(game, "p1", "base", sergeant.id)).toContain(ally);
    expect(game.state.cards[ally]!.exhausted).toBe(true);
  });

  it("does nothing on the opponent's turn even in a showdown", () => {
    const { game, ally, legend } = inShowdown(true);
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p1";
    });
    activate(game, legend);
    resolveAll(game);
    expect(field(game, 0).units).toContain(ally);
    expect(game.state.cards[legend]!.exhausted).toBe(true);
    expect(game.state.turnCounters.targeted.p1).toHaveLength(0);
  });

  it("only moves a friendly unit in the showdown, never the enemy unit", () => {
    const game = makeGame(
      {
        p1: { legend: akali.id, base: [sergeant.id] },
        p2: { base: [poro.id] },
      },
      defs,
    );
    const [enemy] = namedIn(game, "p2", "base", poro.id);
    const [legend] = namedIn(game, "p1", "legendZone", akali.id);
    game.edit((draft) => {
      draft.battlefields[0]!.units.push(enemy!);
      draft.players.p2.base = draft.players.p2.base.filter((id) => id !== enemy);
      draft.battlefields[0]!.controller = "p2";
      draft.cards[draft.battlefields[0]!.card]!.controller = "p2";
    });
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [namedIn(game, "p1", "base", sergeant.id)[0]!],
      destination: { kind: "battlefield", id: field(game, 0).card },
    });
    game.edit((draft) => {
      draft.chain.priority = "p1";
      for (const id of draft.battlefields[0]!.units) draft.cards[id]!.exhausted = true;
    });
    activate(game, legend!);
    resolveAll(game);
    expect(field(game, 0).units).toContain(enemy);
    expect(namedIn(game, "p2", "base", poro.id)).toHaveLength(0);
  });

  it("cannot be activated while exhausted", () => {
    const { game, legend } = inShowdown(false);
    game.edit((draft) => void (draft.cards[legend]!.exhausted = true));
    expect(rejectionOf(() => activate(game, legend)).code).toBe("card_exhausted");
  });
});
