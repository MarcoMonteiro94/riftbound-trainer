import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, hashState, keywordsOf, projectState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { CHEMTECH_ENFORCER } from "@/lib/sim/scripts/cards/chemtech-enforcer";
import {
  attack,
  baseOf,
  defsOf,
  free,
  makeGame,
  optionsOf,
  resolveAll,
  settle,
  toBattlefield,
  type Game,
} from "./helpers";

const enforcer = free("Chemtech Enforcer");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(enforcer, sergeant);
const providers = DEFAULT_RULES.effectProviders;

const enforcerOf = (game: Game) =>
  Object.values(game.state.cards).find((card) => card.defId === enforcer.id)!;

describe("Chemtech Enforcer: [Assault 2]. When you play me, discard 1.", () => {
  it("is registered with Assault 2 and the play trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Chemtech Enforcer")).toBe(true);
    expect(CHEMTECH_ENFORCER.keywords).toEqual([{ id: "assault", value: 2 }]);
  });

  it("has Assault 2: +2 Might while it is an attacker", () => {
    const game = makeGame({ p1: { base: [enforcer.id] }, p2: { base: [sergeant.id] } }, defs);
    const defender = baseOf(game, "p2")[0]!;
    toBattlefield(game, defender, 0);
    const attacker = baseOf(game, "p1")[0]!;
    expect(keywordsOf(game.state, game.defs, attacker, providers)).toEqual([
      { id: "assault", value: 2 },
    ]);
    expect(getMight(game.state, game.defs, attacker, providers)).toBe(2);
    attack(game, [attacker]);
    expect(getMight(game.state, game.defs, attacker, providers)).toBe(4);
  });

  it("asks which card to discard and sends only that one to the trash", () => {
    const game = makeGame({ p1: { hand: [enforcer.id, sergeant.id, sergeant.id] } }, defs);
    game.play(enforcer.id);
    settle(game);
    const hand = game.state.players.p1.hand.slice();
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect([...optionsOf(game)].sort()).toEqual([...hand].sort());
    game.decide([hand[1]!]);
    resolveAll(game);
    expect(game.state.players.p1.trash.map((id) => game.state.cards[id]!.defId)).toEqual([
      sergeant.id,
    ]);
    expect(game.state.players.p1.hand).toHaveLength(1);
    expect(enforcerOf(game)).toBeTruthy();
  });

  it("keeps the discard choice hidden from the opponent", () => {
    const game = makeGame({ p1: { hand: [enforcer.id, sergeant.id, sergeant.id] } }, defs);
    game.play(enforcer.id);
    settle(game);
    const view = projectState(game.state, "p2");
    expect(view.pendingDecision).toMatchObject({ seat: "p1", options: [null, null] });
  });

  it("does nothing when the hand is empty after playing it", () => {
    const game = makeGame({ p1: { hand: [enforcer.id] } }, defs);
    game.play(enforcer.id);
    resolveAll(game);
    expect(game.state.pendingDecision).toBeNull();
    expect(game.state.players.p1.trash).toEqual([]);
    expect(enforcerOf(game)).toBeTruthy();
  });

  it("replays to the same state", () => {
    const run = () => {
      const game = makeGame({ p1: { hand: [enforcer.id, sergeant.id, sergeant.id] } }, defs);
      const hand = game.state.players.p1.hand.slice();
      game.play(enforcer.id);
      settle(game);
      game.decide([hand[1]]);
      resolveAll(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
