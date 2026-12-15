import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, field, free, makeGame, namedIn, placeAt, type Game } from "./helpers";

const pigeons = free("Crimson Pigeons");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(pigeons, sergeant);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

describe("Crimson Pigeons: I have +2 Might while I'm attacking with another unit.", () => {
  it("is registered with the conditional attacking passive", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Crimson Pigeons")).toBe(true);
    expect(CARD_SCRIPTS["Crimson Pigeons"]!.abilities[0]).toMatchObject({
      kind: "passive",
      condition: {
        kind: "all",
        conditions: [
          { kind: "source", filter: { type: "unit", attacking: true } },
          { kind: "count", compare: { op: "gte", value: 1 } },
        ],
      },
      effects: [{ affects: "self", op: { kind: "modifyMight", amount: 2 } }],
    });
  });

  it("has +2 Might while it attacks with another unit, and not when alone or defending", () => {
    const withAlly = makeGame(
      {
        p1: { base: [pigeons.id, sergeant.id] },
        p2: { base: [sergeant.id] },
      },
      defs,
    );
    const [pigeonId, allyId] = namedIn(withAlly, "p1", "base", pigeons.id).concat(
      namedIn(withAlly, "p1", "base", sergeant.id),
    );
    const [enemy] = namedIn(withAlly, "p2", "base", sergeant.id);
    placeAt(withAlly, 0, "p2", [enemy!]);
    expect(mightOf(withAlly, pigeonId!)).toBe(3);
    withAlly.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [pigeonId!, allyId!],
      destination: { kind: "battlefield", id: field(withAlly, 0).card },
    });
    expect(mightOf(withAlly, pigeonId!)).toBe(5);

    const alone = makeGame({ p1: { base: [pigeons.id] }, p2: { base: [sergeant.id] } }, defs);
    const [solo] = namedIn(alone, "p1", "base", pigeons.id);
    const [theirUnit] = namedIn(alone, "p2", "base", sergeant.id);
    placeAt(alone, 0, "p2", [theirUnit!]);
    alone.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [solo!],
      destination: { kind: "battlefield", id: field(alone, 0).card },
    });
    expect(mightOf(alone, solo!)).toBe(3);

    const defending = makeGame(
      {
        p1: { base: [sergeant.id] },
        p2: { base: [pigeons.id, sergeant.id] },
      },
      defs,
    );
    const [attacker] = namedIn(defending, "p1", "base", sergeant.id);
    const [defPigeon, defAlly] = namedIn(defending, "p2", "base", pigeons.id).concat(
      namedIn(defending, "p2", "base", sergeant.id),
    );
    placeAt(defending, 0, "p2", [defPigeon!, defAlly!]);
    defending.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [attacker!],
      destination: { kind: "battlefield", id: field(defending, 0).card },
    });
    expect(mightOf(defending, defPigeon!)).toBe(3);
  });
});
