import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  answer,
  defsOf,
  driveWith,
  free,
  makeGame,
  namedIn,
  optionsOf,
  resolveAll,
} from "./helpers";

const profiteer = free("Profiteer");
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const defs = defsOf(profiteer, sergeant, poro);

function staged() {
  const game = makeGame(
    {
      p1: { hand: [profiteer.id], base: [sergeant.id, poro.id], runes: [] },
      p2: { base: [poro.id] },
    },
    defs,
  );
  const [sergeantId] = namedIn(game, "p1", "base", sergeant.id);
  const [friendlyPoro] = namedIn(game, "p1", "base", poro.id);
  const [enemyPoro] = namedIn(game, "p2", "base", poro.id);
  return { game, sergeantId: sergeantId!, friendlyPoro: friendlyPoro!, enemyPoro: enemyPoro! };
}

describe("Profiteer: When you play me, you may disempower something you control to empower a legend, unit, or gear.", () => {
  it("is registered with the optional play trigger, disempower and empower", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Profiteer")).toBe(true);
    expect(CARD_SCRIPTS["Profiteer"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      optional: true,
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choose", filter: { controller: "friendly" } },
          { kind: "disempower" },
          { kind: "choose" },
          { kind: "empower" },
        ],
      },
    });
  });

  it("accepting moves the Empowered status from a friendly object to another target", () => {
    const { game, sergeantId, friendlyPoro } = staged();
    game.edit((draft) => {
      draft.cards[sergeantId]!.empowered = true;
    });
    game.play(profiteer.id);
    const choices: (readonly string[])[] = [];
    driveWith(game, (decision) => {
      if (decision.kind === "yesNo") return true;
      if (decision.kind === "chooseObjects") {
        choices.push(decision.options as readonly string[]);
        return [choices.length === 1 ? sergeantId : friendlyPoro];
      }
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(game.state.cards[sergeantId]!.empowered ?? false).toBe(false);
    expect(game.state.cards[friendlyPoro]!.empowered).toBe(true);
    expect(choices).toHaveLength(2);
  });

  it("only offers friendly objects you control to disempower", () => {
    const { game, enemyPoro } = staged();
    game.play(profiteer.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    answer(game, true);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    const firstOptions = optionsOf(game);
    expect(firstOptions).not.toContain(enemyPoro);
    expect(firstOptions.some((id) => game.state.cards[id]!.defId === profiteer.id)).toBe(true);
    game.decide([firstOptions[0]!]);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    game.decide([optionsOf(game)[0]!]);
    resolveAll(game);
  });

  it("declining changes nothing", () => {
    const { game, sergeantId, friendlyPoro } = staged();
    game.edit((draft) => {
      draft.cards[sergeantId]!.empowered = true;
    });
    game.play(profiteer.id);
    answer(game, false);
    resolveAll(game);
    expect(game.state.cards[sergeantId]!.empowered).toBe(true);
    expect(game.state.cards[friendlyPoro]!.empowered ?? false).toBe(false);
  });
});
