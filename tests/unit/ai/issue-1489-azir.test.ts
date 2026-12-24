/**
 * #1489: o Azir não se desarma. Equip pago conta a runa reciclada e o que ela atrasa, não vai
 * para uma unidade exausta na Base, e Arise! vale pelos Sand Soldiers que cria.
 */
import { describe, expect, it } from "vitest";
import { botInput, botRng, heuristicBot } from "@/lib/sim/ai";
import { DEFAULT_RULES, type IntentInput } from "@/lib/sim/engine";
import {
  def,
  defsOf,
  makeGame,
  namedIn,
  toBattlefield,
  type Game,
} from "../scripts/lot-308/helpers";

const azir = def("Azir - Emperor of the Sands");
const arise = def("Arise!");
const sword = def("B.F. Sword");
const shield = def("Doran's Shield");
const herald = def("Eye of the Herald");
const discipline = def("Discipline");
const order = def("Order Rune");
const calm = def("Calm Rune");
const soldier = def("Pit Rookie");
const defs = defsOf(azir, arise, sword, shield, herald, discipline, order, calm, soldier);

const runes = (orders: number, calms: number) => [
  ...Array.from({ length: orders }, () => order.id),
  ...Array.from({ length: calms }, () => calm.id),
];

function ask(game: Game): IntentInput {
  return heuristicBot.choose(
    botInput(game.state, "p1", game.defs, {
      rng: botRng(1489, "p1", game.state.seq),
      rules: DEFAULT_RULES,
    }),
  );
}

const exhaust = (game: Game, defId: string) => {
  const [id] = namedIn(game, "p1", "base", defId);
  game.edit((draft) => {
    draft.cards[id!]!.exhausted = true;
  });
};

const equips = (intent: IntentInput) =>
  intent.type === "activateAbility" && intent.abilityId.startsWith("kw:equip");

describe("#1489 Equip pago", () => {
  it("does not stack on an exhausted unit in the Base", () => {
    const game = makeGame(
      { p1: { base: [soldier.id, sword.id, herald.id, ...runes(3, 3)] } },
      defs,
    );
    exhaust(game, soldier.id);
    const [unit] = namedIn(game, "p1", "base", soldier.id);
    const [gear] = namedIn(game, "p1", "base", herald.id);
    game.edit((draft) => {
      draft.cards[gear!]!.attachedTo = unit!;
    });
    expect(equips(ask(game))).toBe(false);
  });

  it("equips a unit at a Battlefield when the rune delays nothing", () => {
    const game = makeGame({ p1: { base: [soldier.id, sword.id, ...runes(3, 3)] } }, defs);
    toBattlefield(game, namedIn(game, "p1", "base", soldier.id)[0]!);
    expect(equips(ask(game))).toBe(true);
  });

  it("does not recycle the rune that a card in hand needs next turn", () => {
    // Arise! custa 6: com 4 runas dá para jogar no próximo turno; com 3, não.
    const game = makeGame(
      { p1: { hand: [arise.id], base: [soldier.id, sword.id, ...runes(4, 0)] } },
      defs,
    );
    toBattlefield(game, namedIn(game, "p1", "base", soldier.id)[0]!);
    expect(equips(ask(game))).toBe(false);
  });
});

describe("#1489 Arise!", () => {
  it("comes before another Equipment and a Might spell with four Equipment on the board", () => {
    const game = makeGame(
      {
        p1: {
          hand: [arise.id, shield.id, discipline.id],
          base: [herald.id, sword.id, sword.id, shield.id, ...runes(4, 3)],
          legend: azir.id,
        },
      },
      defs,
    );
    const intent = ask(game);
    const [card] = namedIn(game, "p1", "hand", arise.id);
    expect(intent).toMatchObject({ type: "playCard", cardId: card });
  });
});
