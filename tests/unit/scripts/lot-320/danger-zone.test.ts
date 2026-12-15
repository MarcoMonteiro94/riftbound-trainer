import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, hashState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  answer,
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  resolveAll,
  rune,
  type Game,
} from "../lot-317/helpers";

const spell = free("Danger Zone");
const mech = free("Breakneck Mech");
const other = free("Vanguard Sergeant");
const defs = defsOf(spell, mech, other, rune);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

function play(pay: boolean, runes = 4) {
  const game = makeGame(
    {
      p1: {
        hand: [spell.id],
        base: [mech.id, other.id],
        runes: Array<string>(runes).fill(rune.id),
      },
      p2: { base: [mech.id] },
    },
    defs,
  );
  game.play(spell.id);
  if (game.state.pendingDecision !== null) {
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    answer(game, pay);
  }
  resolveAll(game);
  return game;
}

describe("Danger Zone: [Reaction]. [Repeat] [1][A]. Give your Mechs +1 Might this turn.", () => {
  it("is registered with Repeat [1][A] and the Mech Might buff", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Danger Zone")).toBe(true);
    expect(CARD_SCRIPTS["Danger Zone"]!.keywords).toEqual([
      { id: "repeat", value: { energy: 1, power: ["A"] } },
    ]);
    expect(CARD_SCRIPTS["Danger Zone"]!.effect).toMatchObject({
      kind: "giveMight",
      target: { type: "unit", controller: "friendly", tags: ["Mech"] },
      amount: 1,
      duration: "thisTurn",
    });
    expect(def("Danger Zone").keywords).toContainEqual({ id: "reaction" });
  });

  it("gives only your Mechs +1 Might this turn, not other units nor enemy Mechs", () => {
    const game = makeGame(
      { p1: { hand: [spell.id], base: [mech.id, other.id] }, p2: { base: [mech.id] } },
      defs,
    );
    const [mine] = namedIn(game, "p1", "base", mech.id);
    const [plain] = namedIn(game, "p1", "base", other.id);
    const [enemy] = namedIn(game, "p2", "base", mech.id);
    const before = mightOf(game, mine!);
    const plainBefore = mightOf(game, plain!);
    const enemyBefore = mightOf(game, enemy!);
    game.play(spell.id);
    if (game.state.pendingDecision !== null) answer(game, false);
    resolveAll(game);
    expect(mightOf(game, mine!)).toBe(before + 1);
    expect(mightOf(game, plain!)).toBe(plainBefore);
    expect(mightOf(game, enemy!)).toBe(enemyBefore);
  });

  it("Repeat paid applies +2 Might to each of your Mechs; unpaid +1", () => {
    const unpaid = play(false);
    const paid = play(true);
    const [unpaidMech] = namedIn(unpaid, "p1", "base", mech.id);
    const [paidMech] = namedIn(paid, "p1", "base", mech.id);
    expect(mightOf(paid, paidMech!) - mightOf(unpaid, unpaidMech!)).toBe(1);
    const runesInBase = (game: Game) =>
      game.state.players.p1.base.filter((id) => game.state.cards[id]!.defId === rune.id).length;
    // Paying [1][A] recycles one rune for the wild Power: fewer runes stay in Base.
    expect(runesInBase(paid)).toBe(runesInBase(unpaid) - 1);
  });

  it("is a [Reaction]: castable on the opponent's turn", () => {
    const game = makeGame(
      { p1: { hand: [spell.id], base: [mech.id] }, p2: { base: [], mainDeck: [] } },
      defs,
    );
    const [mine] = namedIn(game, "p1", "base", mech.id);
    const before = mightOf(game, mine!);
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p1";
    });
    game.play(spell.id, { seat: "p1" });
    if (game.state.pendingDecision !== null) answer(game, false);
    resolveAll(game);
    expect(mightOf(game, mine!)).toBe(before + 1);
  });

  it("without enough runes for Repeat, resolves once with no optional question", () => {
    const game = makeGame(
      {
        p1: { hand: [spell.id], base: [mech.id] },
      },
      defs,
    );
    const [mine] = namedIn(game, "p1", "base", mech.id);
    const before = mightOf(game, mine!);
    game.play(spell.id);
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    expect(mightOf(game, mine!)).toBe(before + 1);
  });

  it("replays deterministically", () => {
    expect(hashState(play(true).state)).toBe(hashState(play(true).state));
  });
});
