import { describe, expect, it } from "vitest";
import { tokenDefinitionId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, driveWith, free, makeGame, namedIn, placeAt, settle, type Game } from "./helpers";

const renata = free("Renata Glasc - Chem-Baroness");
const poro = free("Daring Poro");
const gust = free("Gust");
const defs = defsOf(renata, poro, gust);

function holdForP1(accept: boolean): Game {
  const game = makeGame(
    {
      p1: { legend: renata.id, base: [poro.id], mainDeck: Array<string>(8).fill(gust.id) },
      p2: { mainDeck: Array<string>(8).fill(gust.id) },
    },
    defs,
  );
  const [unit] = namedIn(game, "p1", "base", poro.id);
  placeAt(game, 0, "p1", [unit!]);
  game.apply({ type: "endTurn", seat: "p1" });
  settle(game);
  game.apply({ type: "endTurn", seat: "p2" });
  settle(game);
  driveWith(game, (decision) => {
    if (decision.kind === "yesNo") return accept;
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
  return game;
}

describe("Renata Glasc - Chem-Baroness: may exhaust on hold to play Gold; near victory your Gold adds an extra Energy.", () => {
  it("is registered with the optional hold trigger and the Gold Add bonus", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Renata Glasc - Chem-Baroness")).toBe(true);
    expect(CARD_SCRIPTS["Renata Glasc - Chem-Baroness"]!.abilities).toMatchObject([
      {
        kind: "triggered",
        optional: true,
        cost: { exhaustSelf: true },
        trigger: { event: "scored", method: "hold", player: "you" },
        effect: { kind: "playToken", token: "Gold", count: 1, location: "base", exhausted: true },
      },
      {
        kind: "passive",
        condition: { kind: "withinVictoryScore", whose: "you", distance: 3 },
        effects: [
          {
            affects: { player: "you" },
            op: { kind: "bonusAdd", source: { type: "gear", name: "Gold" }, energy: 1 },
          },
        ],
      },
    ]);
  });

  it("may exhaust itself on hold to play an exhausted Gold token", () => {
    const game = holdForP1(true);
    const gold = namedIn(game, "p1", "base", tokenDefinitionId("Gold"));
    expect(gold).toHaveLength(1);
    expect(game.state.cards[gold[0]!]!.exhausted).toBe(true);
    const [legend] = namedIn(game, "p1", "legendZone", renata.id);
    expect(game.state.cards[legend!]!.exhausted).toBe(true);
  });

  it("does not play Gold when declined and keeps the legend ready", () => {
    const declined = holdForP1(false);
    expect(namedIn(declined, "p1", "base", tokenDefinitionId("Gold"))).toHaveLength(0);
    const [legend] = namedIn(declined, "p1", "legendZone", renata.id);
    expect(declined.state.cards[legend!]!.exhausted).toBe(false);
  });

  it("your Gold adds an additional Energy only when your score is within 3 points of the Victory Score", () => {
    const activateGold = (points: number) => {
      const game = makeGame({ p1: { legend: renata.id, base: [tokenDefinitionId("Gold")] } }, defs);
      game.edit((draft) => {
        draft.players.p1.points = points;
      });
      const [gold] = namedIn(game, "p1", "base", tokenDefinitionId("Gold"));
      game.apply({ type: "activateAbility", seat: "p1", sourceId: gold!, abilityId: "add" });
      return game;
    };
    const near = activateGold(5);
    expect(near.state.runePools.p1.universal).toBe(1);
    expect(near.state.runePools.p1.energy).toBe(1);
    const far = activateGold(4);
    expect(far.state.runePools.p1.universal).toBe(1);
    expect(far.state.runePools.p1.energy).toBe(0);
  });
});
