import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, type CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { attack, defsOf, free, makeGame, namedIn, placeAt, resolveAll, type Game } from "./helpers";

const fiora = free("Fiora - Peerless");
const poro = free("Daring Poro");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(fiora, poro, sergeant);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: CardInstanceId) => getMight(game.state, game.defs, id, providers);

function attackWith(options: { ally?: boolean; enemies?: number } = {}) {
  const game = makeGame(
    {
      p1: { base: [fiora.id, ...(options.ally ? [poro.id] : [])] },
      p2: {
        base: Array.from({ length: options.enemies ?? 1 }, () => sergeant.id),
      },
    },
    defs,
  );
  const [fioraId] = namedIn(game, "p1", "base", fiora.id);
  const allyId = options.ally ? namedIn(game, "p1", "base", poro.id)[0]! : undefined;
  const enemyIds = namedIn(game, "p2", "base", sergeant.id);
  placeAt(game, 0, "p2", enemyIds);
  attack(game, [fioraId!, ...(allyId === undefined ? [] : [allyId])]);
  resolveAll(game);
  return { game, fioraId: fioraId!, allyId, enemyIds };
}

function defendWith(options: { ally?: boolean } = {}) {
  const game = makeGame(
    {
      p1: { base: [poro.id] },
      p2: { base: [fiora.id, ...(options.ally ? [poro.id] : [])] },
    },
    defs,
  );
  const [fioraId] = namedIn(game, "p2", "base", fiora.id);
  const allyId = options.ally ? namedIn(game, "p2", "base", poro.id)[0]! : undefined;
  const [attacker] = namedIn(game, "p1", "base", poro.id);
  placeAt(game, 0, "p2", [fioraId!, ...(allyId === undefined ? [] : [allyId])]);
  attack(game, [attacker!]);
  resolveAll(game);
  return { game, fioraId: fioraId!, allyId };
}

describe("Fiora - Peerless: When I attack or defend one on one, double my Might this combat.", () => {
  it("is registered with attack and defend one-on-one triggers", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Fiora - Peerless")).toBe(true);
    expect(CARD_SCRIPTS["Fiora - Peerless"]!.abilities).toMatchObject([
      {
        kind: "triggered",
        trigger: { event: "combatStarted", role: "attacker", filter: { self: true } },
        effect: { kind: "double", target: "self", duration: "thisCombat" },
      },
      {
        kind: "triggered",
        trigger: { event: "combatStarted", role: "defender", filter: { self: true } },
        effect: { kind: "double", target: "self", duration: "thisCombat" },
      },
    ]);
  });

  it("doubles her Might when she attacks alone into a single defender", () => {
    const { game, fioraId } = attackWith();
    expect(mightOf(game, fioraId)).toBe(6);
  });

  it("doubles her Might when she defends alone against a single attacker", () => {
    const { game, fioraId } = defendWith();
    expect(mightOf(game, fioraId)).toBe(6);
  });

  it("does not double when another friendly unit is there or there is more than one enemy", () => {
    const withAlly = attackWith({ ally: true });
    expect(mightOf(withAlly.game, withAlly.fioraId)).toBe(3);

    const againstTwo = attackWith({ enemies: 2 });
    expect(mightOf(againstTwo.game, againstTwo.fioraId)).toBe(3);

    const defendWithAlly = defendWith({ ally: true });
    expect(mightOf(defendWithAlly.game, defendWithAlly.fioraId)).toBe(3);
  });
});
