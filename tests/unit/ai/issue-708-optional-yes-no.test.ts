import { describe, expect, it } from "vitest";
import { botInput, botRng, heuristicBot } from "@/lib/sim/ai";
import { moveCard } from "@/lib/sim/engine";
import { def, defsOf, free, makeGame, toTrash } from "../scripts/lot-308/helpers";
import { bodyRune } from "../scripts/lot-327/helpers";

const nilah = free("Nilah - Joyful Ascetic");
const glasc = free("Glasc Mixologist");
const poro = def("Daring Poro");
const blast = free("Blast of Power");
const defs = defsOf(nilah, glasc, poro, blast, bodyRune);

type Game = ReturnType<typeof makeGame>;

function choose(game: Game) {
  const input = botInput(game.state, "p1", game.defs, { rng: botRng(1, "p1", game.state.seq) });
  return { input, intent: heuristicBot.choose(input) };
}

describe("#708: the bot answers optional yesNo decisions", () => {
  it("pays Accelerate for Nilah - Joyful Ascetic when it has spare energy", () => {
    const game = makeGame(
      { p1: { hand: [nilah.id], runes: Array<string>(4).fill(bodyRune.id) } },
      defs,
    );
    game.play(nilah.id);
    expect(game.state.pendingDecision).toMatchObject({
      kind: "yesNo",
      params: { keyword: "accelerate" },
    });
    const { intent } = choose(game);
    expect(intent).toMatchObject({ type: "decide", answer: true });
  });

  it("accepts the optional Glasc Mixologist Deathknell when a cheap unit waits in the trash", () => {
    const game = makeGame({ p1: { hand: [glasc.id, poro.id, blast.id] } }, defs);
    const [glascId, poroId, blastId] = game.state.players.p1.hand;
    toTrash(game, poroId!, "p1");
    game.edit((draft) => {
      moveCard(draft, glascId!, { zone: "battlefield", battlefield: 0, slot: "units" });
      draft.battlefields[0]!.controller = "p1";
    });
    game.apply({ type: "playCard", seat: "p1", cardId: blastId! });
    for (let guard = 0; guard < 10 && game.state.pendingDecision === null; guard++) {
      game.passBoth();
    }
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    const { intent } = choose(game);
    expect(intent).toMatchObject({ type: "decide", answer: true });
  });
});
