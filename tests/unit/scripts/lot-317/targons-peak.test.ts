import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  becomeField,
  chaosRune,
  conquerWith,
  defsOf,
  free,
  makeGame,
  namedIn,
  optionsOf,
  resolveAll,
  settle,
  type Game,
} from "./helpers";

const peak = free("Targon's Peak");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(peak, sergeant, gust, chaosRune);

const exhaustedOwn = (game: Game) =>
  game.state.players.p1.base.filter(
    (id) => game.state.cards[id]!.defId === chaosRune.id && game.state.cards[id]!.exhausted,
  );

function conquer() {
  const game = makeGame(
    {
      p1: {
        base: [sergeant.id],
        exhaustedRunes: Array<string>(3).fill(chaosRune.id),
        mainDeck: Array<string>(8).fill(gust.id),
      },
      p2: {
        exhaustedRunes: Array<string>(2).fill(chaosRune.id),
        mainDeck: Array<string>(8).fill(gust.id),
      },
    },
    defs,
  );
  becomeField(game, 0, "Targon's Peak");
  const [attacker] = namedIn(game, "p1", "base", sergeant.id);
  conquerWith(game, [attacker!]);
  settle(game);
  resolveAll(game);
  return { game };
}

describe("Targon's Peak: When you conquer here, ready 2 runes at the end of this turn.", () => {
  it("is registered with the conquer trigger and delayed ending trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Targon's Peak")).toBe(true);
    expect(CARD_SCRIPTS["Targon's Peak"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "scored", method: "conquer", player: "you", here: true },
      effect: { kind: "createDelayed" },
    });
  });

  it("does not ready immediately; readies 2 friendly exhausted runes at end of turn", () => {
    const { game } = conquer();
    expect(exhaustedOwn(game)).toHaveLength(3);
    expect(game.state.delayed).toHaveLength(1);
    const enemyRunes = game.state.players.p2.base.filter(
      (id) => game.state.cards[id]!.defId === chaosRune.id,
    );
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect([...optionsOf(game)].sort()).toEqual([...exhaustedOwn(game)].sort());
    for (const enemy of enemyRunes) expect(optionsOf(game)).not.toContain(enemy);
    game.decide(optionsOf(game).slice(0, 2));
    resolveAll(game);
    expect(exhaustedOwn(game)).toHaveLength(1);
  });

  it("readies fewer when fewer are exhausted", () => {
    const game = makeGame(
      {
        p1: {
          base: [sergeant.id],
          exhaustedRunes: [chaosRune.id],
          mainDeck: Array<string>(8).fill(gust.id),
        },
        p2: { mainDeck: Array<string>(8).fill(gust.id) },
      },
      defs,
    );
    becomeField(game, 0, "Targon's Peak");
    const [attacker] = namedIn(game, "p1", "base", sergeant.id);
    conquerWith(game, [attacker!]);
    settle(game);
    resolveAll(game);
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    if (game.state.pendingDecision?.kind === "chooseObjects") game.decide(optionsOf(game));
    resolveAll(game);
    expect(exhaustedOwn(game)).toHaveLength(0);
  });
});
