import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, type CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { baseOf, defsOf, free, makeGame, resolveAll, settle, type Game } from "./helpers";

const herald = free("Eclipse Herald");
const prison = free("Rune Prison");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(herald, prison, sergeant);
const providers = DEFAULT_RULES.effectProviders;

const mightOf = (game: Game, id: CardInstanceId) => getMight(game.state, game.defs, id, providers);

/** p1's Eclipse Herald (exhausted) and p2's unit; p1 stuns `target`. */
function stun(target: "enemy" | "self") {
  const game = makeGame(
    {
      p1: { base: [herald.id], hand: [prison.id] },
      p2: { base: [sergeant.id] },
    },
    defs,
  );
  const [mine] = baseOf(game, "p1");
  const [enemy] = baseOf(game, "p2");
  game.edit((draft) => {
    draft.cards[mine!]!.exhausted = true;
  });
  game.play(prison.id);
  if (game.state.pendingDecision) {
    game.decide([target === "enemy" ? enemy! : mine!]);
  }
  settle(game);
  if (game.state.pendingDecision !== null) game.passBoth();
  resolveAll(game);
  return { game, mine: mine!, enemy: enemy! };
}

describe("Eclipse Herald: When you stun an enemy unit, ready me and give me +1 :rb_might: this turn.", () => {
  it("is registered with the stun trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Eclipse Herald")).toBe(true);
    expect(CARD_SCRIPTS["Eclipse Herald"]!.abilities).toHaveLength(1);
  });

  it("readies itself and gets +1 Might when its controller stuns an enemy unit", () => {
    const { game, mine, enemy } = stun("enemy");
    expect(game.state.cards[enemy]!.stunned).toBe(true);
    expect(game.state.cards[mine]!.exhausted).toBe(false);
    expect(mightOf(game, mine)).toBe(8);
    game.apply({ type: "endTurn", seat: "p1" });
    expect(mightOf(game, mine)).toBe(7);
  });

  it("does not trigger when it stuns a friendly unit", () => {
    const { game, mine } = stun("self");
    expect(game.state.cards[mine]!.stunned).toBe(true);
    expect(game.state.cards[mine]!.exhausted).toBe(true);
    expect(mightOf(game, mine)).toBe(7);
  });
});
