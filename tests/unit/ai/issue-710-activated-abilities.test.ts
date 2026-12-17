import { describe, expect, it } from "vitest";
import { moveCard } from "@/lib/sim/engine";
import { botInput, botRng, heuristicBot } from "@/lib/sim/ai";
import { def, defsOf, makeGame } from "../scripts/lot-308/helpers";

const ekko = def("Ekko - Revolutionary");
const poro = def("Daring Poro");
// Costs more than the 3 Energy of the scenario: it stays in hand as the discard.
const patron = def("Cruel Patron");
const defs = defsOf(ekko, poro, patron);

type Game = ReturnType<typeof makeGame>;

/** p1 has Ekko on a battlefield, Energy 3, a Fury Power and `hand` cards in hand. */
function playing(hand: number, hurt: { exhausted: boolean; damage: number }): Game {
  const game = makeGame(
    {
      p1: {
        base: [ekko.id],
        hand: Array<string>(hand).fill(patron.id),
        mainDeck: Array<string>(6).fill(poro.id),
      },
      p2: { mainDeck: Array<string>(6).fill(poro.id) },
    },
    defs,
  );
  const unit = game.state.players.p1.base[0]!;
  game.edit((draft) => {
    moveCard(draft, unit, { zone: "battlefield", battlefield: 0, slot: "units" });
    draft.battlefields[0]!.controller = "p1";
    draft.cards[unit]!.exhausted = hurt.exhausted;
    draft.cards[unit]!.damage = hurt.damage;
    draft.runePools.p1.energy = 3;
    draft.runePools.p1.power.fury = 2;
  });
  return game;
}

function choose(game: Game) {
  const input = botInput(game.state, "p1", game.defs, { rng: botRng(1, "p1", game.state.seq) });
  return { input, intent: heuristicBot.choose(input) };
}

describe("#710: the bot uses activated abilities paid with Energy, Power and a discard", () => {
  it("lists Ekko's banishAndReplay as legal", () => {
    const { input } = choose(playing(2, { exhausted: true, damage: 3 }));
    expect(
      input.legal.some(
        (intent) => intent.type === "activateAbility" && intent.abilityId === "banishAndReplay",
      ),
    ).toBe(true);
  });

  it("re-enters a damaged, exhausted Ekko ready instead of moving", () => {
    const { intent } = choose(playing(2, { exhausted: true, damage: 3 }));
    expect(intent).toMatchObject({ type: "activateAbility", abilityId: "banishAndReplay" });
  });

  it("does not pay Energy, Power and a card to re-enter a ready, undamaged Ekko", () => {
    const { intent } = choose(playing(2, { exhausted: false, damage: 0 }));
    expect(intent.type).not.toBe("activateAbility");
  });

  it("keeps the last card in hand", () => {
    const { intent } = choose(playing(1, { exhausted: true, damage: 3 }));
    expect(intent.type).not.toBe("activateAbility");
  });
});
