import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, hasKeyword } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll, type Game } from "./helpers";

const lillia = free("Lillia - Protector of Dreams");
const call = free("Desert's Call");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(lillia, call, sergeant);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

describe("Lillia - Protector of Dreams", () => {
  it("is registered with the token trigger and the token passive", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Lillia - Protector of Dreams")).toBe(true);
    expect(CARD_SCRIPTS["Lillia - Protector of Dreams"]!.abilities).toHaveLength(2);
  });

  it("grows when its controller plays a token unit, not when a non-token unit is played", () => {
    const game = makeGame(
      {
        p1: { base: [lillia.id], hand: [call.id, sergeant.id] },
      },
      defs,
    );
    const [lilliaId] = namedIn(game, "p1", "base", lillia.id);
    game.play(sergeant.id);
    resolveAll(game);
    expect(mightOf(game, lilliaId!)).toBe(4);
    game.play(call.id);
    resolveAll(game);
    const [token] = namedIn(game, "p1", "base", "token:Sand Soldier");
    expect(token).toBeDefined();
    expect(mightOf(game, lilliaId!)).toBe(5);
  });

  it("gives friendly token units [Tank] but not non-token units; stops when Lillia leaves", () => {
    const game = makeGame({ p1: { base: [lillia.id, sergeant.id], hand: [call.id] } }, defs);
    const [lilliaId] = namedIn(game, "p1", "base", lillia.id);
    const [unit] = namedIn(game, "p1", "base", sergeant.id);
    game.play(call.id);
    resolveAll(game);
    const [token] = namedIn(game, "p1", "base", "token:Sand Soldier");
    expect(hasKeyword(game.state, game.defs, token!, "tank", providers)).toBe(true);
    expect(hasKeyword(game.state, game.defs, unit!, "tank", providers)).toBe(false);
    game.edit((draft) => {
      draft.players.p1.base = draft.players.p1.base.filter((id) => id !== lilliaId);
      draft.players.p1.trash.push(lilliaId!);
    });
    expect(hasKeyword(game.state, game.defs, token!, "tank", providers)).toBe(false);
  });

  it("does not grow when the opponent plays a token unit", () => {
    const game = makeGame(
      {
        p1: { base: [lillia.id] },
        p2: { hand: [call.id] },
      },
      defs,
    );
    const [lilliaId] = namedIn(game, "p1", "base", lillia.id);
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    game.play(call.id, { seat: "p2" });
    resolveAll(game);
    expect(namedIn(game, "p2", "base", "token:Sand Soldier")).toHaveLength(1);
    expect(mightOf(game, lilliaId!)).toBe(4);
  });
});
