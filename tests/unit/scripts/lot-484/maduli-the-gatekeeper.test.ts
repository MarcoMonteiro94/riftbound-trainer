import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
  setPool,
  spellDef,
  unitDef,
  type Game,
} from "./helpers";

const maduli = free("Maduli the Gatekeeper");
const weak = unitDef("weak", 1);
const strong = unitDef("strong", 10);
const readySpell = spellDef("readySpell", {
  kind: "ready",
  target: { type: "unit", controller: "friendly" },
});
const defs = defsOf(maduli, weak, strong, readySpell);

function activate(game: Game, sourceId: string) {
  game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: sourceId as never,
    abilityId: "moveToWeakerEnemyBattlefield",
  });
  for (let guard = 0; guard < 40; guard += 1) {
    if (game.state.pendingDecision !== null) return;
    if (game.state.chain.items.length === 0) return;
    game.passBoth();
  }
  throw new Error("The ability did not settle");
}

describe("Maduli the Gatekeeper: can't be readied; chaos Power to move to a weaker occupied enemy battlefield.", () => {
  it("is registered with the cannot-be-readied restriction and the filtered chosen move", () => {
    expect(CARD_SCRIPTS["Maduli the Gatekeeper"]!.abilities).toMatchObject([
      {
        kind: "passive",
        effects: [{ affects: "self", op: { kind: "restriction", action: "ready" } }],
      },
      {
        id: "moveToWeakerEnemyBattlefield",
        kind: "activated",
        cost: { power: ["chaos"] },
        effect: {
          kind: "move",
          units: "self",
          to: "chosen",
          filter: {
            type: "battlefield",
            controller: "enemy",
            occupied: true,
            totalMightBelowSource: "enemy",
          },
        },
      },
    ]);
  });

  it("offers only occupied enemy battlefields weaker than Maduli, and moves him there", () => {
    const game = makeGame({ p1: { base: [maduli.id] }, p2: { base: [weak.id, strong.id] } }, defs);
    const [maduliId] = namedIn(game, "p1", "base", maduli.id);
    const [weakUnit] = namedIn(game, "p2", "base", weak.id);
    const [strongUnit] = namedIn(game, "p2", "base", strong.id);
    placeAt(game, 0, "p2", [weakUnit!]);
    placeAt(game, 1, "p2", [strongUnit!]);
    setPool(game, 0, { chaos: 1 });
    activate(game, maduliId!);
    // Only the weak battlefield qualifies, so there is nothing to choose.
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    expect(game.state.battlefields[0]!.units).toContain(maduliId);
    expect(game.state.players.p1.base).not.toContain(maduliId);
    expect(game.state.runePools.p1.power.chaos ?? 0).toBe(0);
  });

  it("offers every qualifying battlefield and no Base when there are several", () => {
    const game = makeGame({ p1: { base: [maduli.id] }, p2: { base: [weak.id, weak.id] } }, defs);
    const [maduliId] = namedIn(game, "p1", "base", maduli.id);
    const enemies = namedIn(game, "p2", "base", weak.id);
    placeAt(game, 0, "p2", [enemies[0]!]);
    placeAt(game, 1, "p2", [enemies[1]!]);
    setPool(game, 0, { chaos: 1 });
    activate(game, maduliId!);
    const decision = game.state.pendingDecision!;
    expect(decision).toMatchObject({ kind: "chooseLocation", seat: "p1" });
    expect([...(decision.options as string[])].sort()).toEqual(
      [game.state.battlefields[0]!.card, game.state.battlefields[1]!.card].sort(),
    );
    game.decide(game.state.battlefields[1]!.card);
    resolveAll(game);
    expect(game.state.battlefields[1]!.units).toContain(maduliId);
  });

  it("does not move when no occupied enemy battlefield is weaker (or it is unoccupied)", () => {
    const tooStrong = makeGame({ p1: { base: [maduli.id] }, p2: { base: [strong.id] } }, defs);
    const [maduliId] = namedIn(tooStrong, "p1", "base", maduli.id);
    const [enemy] = namedIn(tooStrong, "p2", "base", strong.id);
    placeAt(tooStrong, 0, "p2", [enemy!]);
    setPool(tooStrong, 0, { chaos: 1 });
    activate(tooStrong, maduliId!);
    expect(tooStrong.state.pendingDecision).toBeNull();
    resolveAll(tooStrong);
    expect(tooStrong.state.players.p1.base).toContain(maduliId);

    const empty = makeGame({ p1: { base: [maduli.id] } }, defs);
    const [emptyId] = namedIn(empty, "p1", "base", maduli.id);
    empty.edit((draft) => {
      draft.battlefields[0]!.controller = "p2";
    });
    setPool(empty, 0, { chaos: 1 });
    activate(empty, emptyId!);
    expect(empty.state.pendingDecision).toBeNull();
    resolveAll(empty);
    expect(empty.state.players.p1.base).toContain(emptyId);
  });

  it("cannot be readied by Awaken or by a spell", () => {
    const game = makeGame(
      {
        p1: {
          base: [maduli.id],
          hand: [readySpell.id],
          mainDeck: Array<string>(5).fill(maduli.id),
        },
        p2: { mainDeck: Array<string>(5).fill(maduli.id) },
      },
      defs,
    );
    const [maduliId] = namedIn(game, "p1", "base", maduli.id);
    game.edit((draft) => {
      draft.cards[maduliId!]!.exhausted = true;
    });
    game.apply({ type: "endTurn", seat: "p1" });
    game.apply({ type: "endTurn", seat: "p2" });
    expect(game.state.cards[maduliId!]!.exhausted).toBe(true);

    const spellGame = makeGame(
      {
        p1: {
          base: [maduli.id],
          hand: [readySpell.id],
          mainDeck: Array<string>(5).fill(maduli.id),
        },
        p2: { mainDeck: Array<string>(5).fill(maduli.id) },
      },
      defs,
    );
    const [blocked] = namedIn(spellGame, "p1", "base", maduli.id);
    spellGame.edit((draft) => {
      draft.cards[blocked!]!.exhausted = true;
    });
    spellGame.play(readySpell.id);
    resolveAll(spellGame);
    expect(spellGame.state.cards[blocked!]!.exhausted).toBe(true);
  });
});
