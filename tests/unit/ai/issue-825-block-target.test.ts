import { describe, expect, it } from "vitest";
import { botInput, botRng, heuristicBot } from "@/lib/sim/ai";
import { hasKeyword, keywordValue, legalIntents, DEFAULT_RULES } from "@/lib/sim/engine";
import { def, defsOf, makeGame, namedIn, optionsOf, resolveAll } from "../scripts/lot-308/helpers";

const block = def("Block");
const pouty = def("Pouty Poro");
const daring = def("Daring Poro");
const fury = def("Fury Rune");
const chaos = def("Chaos Rune");
const defs = defsOf(block, pouty, daring, fury, chaos);

describe("#825: the bot chooses a friendly unit as the target of map[grantKeyword] Block", () => {
  it("gives Shield 3 and Tank only to its own unit", () => {
    const game = makeGame(
      {
        p1: { hand: [block.id], base: [pouty.id], runes: [fury.id, chaos.id] },
        p2: { base: [daring.id] },
      },
      defs,
    );
    const [poutyId] = namedIn(game, "p1", "base", pouty.id);
    const [daringId] = namedIn(game, "p2", "base", daring.id);
    const play = legalIntents(game.state, "p1", game.defs).find(
      (intent) => intent.type === "playCard",
    );
    expect(play).toBeDefined();
    game.apply(play!);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect(optionsOf(game)).toEqual(expect.arrayContaining([poutyId!, daringId!]));

    const answer = heuristicBot.choose(
      botInput(game.state, "p1", game.defs, { rng: botRng(1, "p1", game.state.seq) }),
    );
    expect(answer).toMatchObject({ type: "decide", answer: [poutyId] });
    game.apply(answer);
    resolveAll(game);

    const providers = DEFAULT_RULES.effectProviders;
    expect(hasKeyword(game.state, game.defs, poutyId!, "shield", providers)).toBe(true);
    expect(keywordValue(game.state, game.defs, poutyId!, "shield", providers)).toBe(3);
    expect(hasKeyword(game.state, game.defs, poutyId!, "tank", providers)).toBe(true);
    expect(hasKeyword(game.state, game.defs, daringId!, "shield", providers)).toBe(false);
    expect(hasKeyword(game.state, game.defs, daringId!, "tank", providers)).toBe(false);
  });
});
