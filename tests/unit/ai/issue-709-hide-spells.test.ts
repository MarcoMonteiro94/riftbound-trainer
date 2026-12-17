import { describe, expect, it } from "vitest";
import { moveCard, type IntentInput } from "@/lib/sim/engine";
import { botInput, botRng, heuristicBot } from "@/lib/sim/ai";
import { def, defsOf, makeGame } from "../scripts/lot-308/helpers";
import { bodyRune } from "../scripts/lot-327/helpers";

const spriteCall = def("Sprite Call");
const block = def("Block");
const poro = def("Daring Poro");
const defs = defsOf(spriteCall, block, poro, bodyRune);

type Game = ReturnType<typeof makeGame>;

/** p1 controls a battlefield, has power for Hide and holds only `hand`. */
function holding(hand: string[]): Game {
  const game = makeGame(
    {
      p1: {
        hand: [...hand],
        base: [poro.id],
        mainDeck: Array<string>(6).fill(poro.id),
        runes: Array<string>(6).fill(bodyRune.id),
      },
      p2: { mainDeck: Array<string>(6).fill(poro.id) },
    },
    defs,
  );
  const unit = game.state.players.p1.base[0]!;
  game.edit((draft) => {
    moveCard(draft, unit, { zone: "battlefield", battlefield: 0, slot: "units" });
    draft.battlefields[0]!.controller = "p1";
  });
  return game;
}

function choose(game: Game, hideLegal = true) {
  const input = botInput(game.state, "p1", game.defs, { rng: botRng(1, "p1", game.state.seq) });
  expect(input.legal.some((intent) => intent.type === "hide")).toBe(hideLegal);
  return heuristicBot.choose(input);
}

describe("#709: the bot hides [Hidden] spells", () => {
  it.each([
    ["Sprite Call (token)", spriteCall.id],
    ["Block (Shield and Tank)", block.id],
  ])("hides %s instead of ending the turn", (_label, id) => {
    const game = holding([id]);
    expect(choose(game)).toMatchObject({
      type: "hide",
      battlefieldId: game.state.battlefields[0]!.card,
    });
  });

  it("plays the hidden Sprite Call from the Facedown Zone on a later turn", () => {
    const game = holding([spriteCall.id]);
    const hide = choose(game) as Extract<IntentInput, { type: "hide" }>;
    game.apply(hide);
    const facedown = game.state.battlefields.find(
      (field) => field.card === hide.battlefieldId,
    )!.facedown;
    expect(facedown).not.toBeNull();
    game.apply({ type: "endTurn", seat: "p1" });
    game.apply({ type: "endTurn", seat: "p2" });
    // It spends the turn's plays (the freshly drawn units too) and includes the facedown card.
    const played: unknown[] = [];
    for (let guard = 0; guard < 12; guard++) {
      if (game.state.chain.items.length > 0 && game.state.pendingDecision === null) {
        game.passBoth();
        continue;
      }
      const intent = choose(game, false);
      if (intent.type !== "playCard") break;
      played.push(intent);
      game.apply(intent);
    }
    expect(played).toContainEqual(expect.objectContaining({ type: "playCard", cardId: facedown }));
  });
});
