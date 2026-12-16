import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, hasKeyword } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  free,
  makeGame,
  namedIn,
  probeSpell,
  resolveAll,
  setExhausted,
  type Game,
} from "./helpers";

const kayn = free("Kayn - Unleashed");
const poro = free("Daring Poro");
const ping = probeSpell(
  "ping",
  "Ping",
  {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
      { kind: "deal", target: { bound: "unit" }, amount: 3 },
    ],
  },
  { keywords: [{ id: "action" }] },
);
const defs = defsOf(kayn, poro, ping.def);
const providers = DEFAULT_RULES.effectProviders;

function stage() {
  const game = makeGame(
    {
      p1: { base: [kayn.id], hand: [ping.def.id, ping.def.id] },
      p2: { base: [poro.id] },
    },
    defs,
    [ping.script],
  );
  game.edit((draft) => {
    for (const bf of draft.battlefields) bf.controller = "p1";
  });
  const [id] = namedIn(game, "p1", "base", kayn.id);
  return { game, id: id! };
}

function move(game: Game, id: string, index: number) {
  game.apply({
    type: "standardMove",
    seat: "p1",
    unitIds: [id],
    destination: { kind: "battlefield", id: game.state.battlefields[index]!.card },
  });
  setExhausted(game, id as never, false);
}

function pingUnit(game: Game, target: string) {
  game.play(ping.def.id);
  game.decide([target]);
  resolveAll(game);
}

describe("Kayn - Unleashed: [Ganking]. If I have moved twice this turn, I don't take damage.", () => {
  it("is registered with Ganking and the moved-twice damage replacement", () => {
    expect(CARD_SCRIPTS["Kayn - Unleashed"]!.keywords).toEqual([{ id: "ganking" }]);
    expect(CARD_SCRIPTS["Kayn - Unleashed"]!.abilities[0]).toMatchObject({
      kind: "replacement",
      event: "dealDamage",
      filter: { self: true },
      condition: { kind: "movedTimesThisTurn", compare: { op: "gte", value: 2 } },
      replaceWith: "skip",
    });
  });

  it("takes damage normally before its second Move", () => {
    const { game, id } = stage();
    expect(hasKeyword(game.state, game.defs, id, "ganking", providers)).toBe(true);
    move(game, id, 0);
    pingUnit(game, id);
    expect(game.state.cards[id]!.damage).toBe(3);
  });

  it("takes no damage after moving twice, and damage is not marked", () => {
    const { game, id } = stage();
    move(game, id, 0);
    move(game, id, 1);
    expect(game.state.cards[id]!.movesThisTurn).toBe(2);
    pingUnit(game, id);
    expect(game.state.cards[id]!.damage).toBe(0);
  });
});
