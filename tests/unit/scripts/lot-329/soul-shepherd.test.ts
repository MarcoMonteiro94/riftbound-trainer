import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll, type Game } from "./helpers";

const shepherd = free("Soul Shepherd");
const sergeant = free("Vanguard Sergeant");
const spriteCall = free("Sprite Call");
const defs = defsOf(shepherd, sergeant, spriteCall);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

describe("Soul Shepherd: Your token units have +1 Might.", () => {
  it("is registered with the friendly token passive", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Soul Shepherd")).toBe(true);
    expect(CARD_SCRIPTS["Soul Shepherd"]!.abilities[0]).toMatchObject({
      kind: "passive",
      effects: [
        {
          affects: { type: "unit", controller: "friendly", token: true },
          op: { kind: "modifyMight", amount: 1 },
          duration: "whileSourceOnBoard",
        },
      ],
    });
  });

  it("gives +1 Might to your token units only, and stops when Shepherd leaves", () => {
    const game = makeGame(
      {
        p1: { base: [shepherd.id, sergeant.id], hand: [spriteCall.id] },
        p2: { hand: [spriteCall.id] },
      },
      defs,
    );
    const [shepherdId] = namedIn(game, "p1", "base", shepherd.id);
    const [unit] = namedIn(game, "p1", "base", sergeant.id);
    game.play(spriteCall.id);
    resolveAll(game);
    const [token] = namedIn(game, "p1", "base", "token:Sprite");
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    game.play(spriteCall.id, { seat: "p2" });
    resolveAll(game);
    const [enemyToken] = namedIn(game, "p2", "base", "token:Sprite");
    expect(mightOf(game, token!)).toBe(4);
    expect(mightOf(game, unit!)).toBe(4);
    expect(mightOf(game, enemyToken!)).toBe(3);
    game.edit((draft) => {
      draft.players.p1.base = draft.players.p1.base.filter((id) => id !== shepherdId);
      draft.players.p1.trash.push(shepherdId!);
    });
    expect(mightOf(game, token!)).toBe(3);
  });
});
