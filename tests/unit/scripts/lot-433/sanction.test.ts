import { describe, expect, it } from "vitest";
import { hashState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  opponentsTurn,
  rejectionOf,
  resolveAll,
  settle,
  type Game,
} from "./helpers";

const spell = free("Sanction");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(spell, sergeant, gust);

function castMode(game: Game, mode: "0" | "1", target?: string) {
  game.play(spell.id);
  // #598: a mode with no legal target is not offered; the only viable one is taken at once.
  if (game.state.pendingDecision?.kind === "chooseMode") game.decide([mode]);
  if (target !== undefined && game.state.pendingDecision?.kind === "chooseObjects") {
    game.decide([target]);
  }
  resolveAll(game);
}

function endP1Turn(game: Game) {
  game.apply({ type: "endTurn", seat: "p1" });
  settle(game);
  resolveAll(game);
}

describe("Sanction: [Reaction]. Choose one — empower a unit and disempower it at end of turn, or disempower an Empowered unit and empower it at end of turn.", () => {
  it("is registered with the two modes and the printed Reaction keyword", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Sanction")).toBe(true);
    expect(CARD_SCRIPTS["Sanction"]!.effect).toMatchObject({ kind: "chooseMode", count: 1 });
    expect(def("Sanction").keywords).toContainEqual({ id: "reaction" });
  });

  it("mode 0 empowers a chosen unit, then disempowers it at end of turn", () => {
    const game = makeGame(
      {
        p1: { hand: [spell.id], mainDeck: Arr(gust.id) },
        p2: { base: [sergeant.id], mainDeck: Arr(gust.id) },
      },
      defs,
    );
    const [unit] = namedIn(game, "p2", "base", sergeant.id);
    castMode(game, "0", unit!);
    expect(game.state.cards[unit!]!.empowered).toBe(true);
    endP1Turn(game);
    expect(game.state.cards[unit!]!.empowered).toBeUndefined();
    expect(namedIn(game, "p1", "trash", spell.id)).toHaveLength(1);
  });

  it("mode 1 offers only Empowered units, disempowers now and empowers again at end of turn", () => {
    const game = makeGame(
      {
        p1: { hand: [spell.id], mainDeck: Arr(gust.id) },
        p2: { base: [sergeant.id, sergeant.id, sergeant.id], mainDeck: Arr(gust.id) },
      },
      defs,
    );
    const [empowered, otherEmpowered, plain] = namedIn(game, "p2", "base", sergeant.id);
    game.edit((draft) => {
      draft.cards[empowered!]!.empowered = true;
      draft.cards[otherEmpowered!]!.empowered = true;
    });
    game.play(spell.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseMode", seat: "p1" });
    game.decide(["1"]);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    const options = game.state.pendingDecision!.options as readonly string[];
    expect([...options].sort()).toEqual([empowered!, otherEmpowered!].sort());
    expect(options).not.toContain(plain);
    game.decide([empowered!]);
    resolveAll(game);
    expect(game.state.cards[empowered!]!.empowered).toBeUndefined();
    expect(game.state.cards[otherEmpowered!]!.empowered).toBe(true);
    endP1Turn(game);
    expect(game.state.cards[empowered!]!.empowered).toBe(true);
    expect(game.state.cards[plain!]!.empowered).toBeUndefined();
  });

  it("does not offer mode 1 when no unit is Empowered and rejects a play with no unit", () => {
    const noEmpowered = makeGame(
      { p1: { hand: [spell.id], mainDeck: Arr(gust.id) }, p2: { base: [sergeant.id] } },
      defs,
    );
    noEmpowered.play(spell.id);
    expect(noEmpowered.state.pendingDecision).not.toMatchObject({ kind: "chooseMode" });

    const none = makeGame({ p1: { hand: [spell.id], mainDeck: Arr(gust.id) } }, defs);
    expect(rejectionOf(() => none.play(spell.id)).code).toBe("no_legal_targets");
  });

  it("is a Reaction castable on the opponent's turn", () => {
    const game = makeGame(
      {
        p1: { hand: [spell.id], mainDeck: Arr(gust.id) },
        p2: { base: [sergeant.id], mainDeck: Arr(gust.id) },
      },
      defs,
    );
    opponentsTurn(game);
    game.play(spell.id, { seat: "p1" });
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
  });

  it("replays deterministically", () => {
    const run = () => {
      const game = makeGame(
        {
          p1: { hand: [spell.id], mainDeck: Arr(gust.id) },
          p2: { base: [sergeant.id], mainDeck: Arr(gust.id) },
        },
        defs,
      );
      const [unit] = namedIn(game, "p2", "base", sergeant.id);
      castMode(game, "0", unit!);
      endP1Turn(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});

function Arr(id: string): string[] {
  return Array<string>(4).fill(id);
}
