import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, type CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { cast, defsOf, free, makeGame, namedIn, resolveAll, def } from "./helpers";

const student = free("Ravenbloom Student");
const progress = free("Progress Day");
const gear = free("Seal of Insight");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(student, progress, gear, sergeant, def("Mind Rune"));
const providers = DEFAULT_RULES.effectProviders;
const might = (game: ReturnType<typeof makeGame>, id: CardInstanceId) =>
  getMight(game.state, game.defs, id, providers);

describe("Ravenbloom Student: When you play a spell, give me +1 Might this turn.", () => {
  it("is registered", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Ravenbloom Student")).toBe(true);
  });

  it("gains +1 Might this turn when its controller plays a spell", () => {
    const game = makeGame(
      {
        p1: {
          hand: [student.id, progress.id],
          mainDeck: Array<string>(4).fill(sergeant.id),
        },
        p2: { mainDeck: [sergeant.id] },
      },
      defs,
    );
    cast(game, student.id);
    const [unit] = namedIn(game, "p1", "base", student.id);
    expect(might(game, unit!)).toBe(2);
    cast(game, progress.id);
    expect(might(game, unit!)).toBe(3);
    game.apply({ type: "endTurn", seat: "p1" });
    expect(might(game, unit!)).toBe(2);
  });

  it("does not trigger on a unit or gear", () => {
    const game = makeGame({ p1: { hand: [student.id, gear.id, sergeant.id] } }, defs);
    cast(game, student.id);
    const [unit] = namedIn(game, "p1", "base", student.id);
    cast(game, gear.id);
    cast(game, sergeant.id);
    expect(might(game, unit!)).toBe(2);
  });

  it("stacks for each spell played", () => {
    const game = makeGame(
      {
        p1: {
          hand: [student.id, progress.id, progress.id],
          mainDeck: Array<string>(8).fill(sergeant.id),
        },
        p2: { mainDeck: [sergeant.id] },
      },
      defs,
    );
    cast(game, student.id);
    const [unit] = namedIn(game, "p1", "base", student.id);
    cast(game, progress.id);
    cast(game, progress.id);
    expect(might(game, unit!)).toBe(4);
  });

  it("does not trigger on an opponent's spell", () => {
    const game = makeGame(
      {
        p1: { base: [student.id] },
        p2: {
          hand: [progress.id],
          mainDeck: Array<string>(4).fill(sergeant.id),
        },
      },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", student.id);
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    game.play(progress.id, { seat: "p2" });
    resolveAll(game);
    expect(might(game, unit!)).toBe(2);
  });
});
