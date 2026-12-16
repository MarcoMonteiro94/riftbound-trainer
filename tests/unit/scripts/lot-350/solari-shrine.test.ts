import { describe, expect, it } from "vitest";
import type { CardInstanceId, Seat } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, driveWith, dummy, free, makeGame, namedIn, resolveAll, spellDef } from "./helpers";

const shrine = free("Solari Shrine");
const victim = dummy("stunned-victim", 2);
const gust = free("Gust");
const killSpell = spellDef("kill-one", "Kill One");
const killScript = {
  name: "Kill One",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "target" },
      { kind: "kill", target: { bound: "target" } },
    ],
  },
};
const defs = defsOf(shrine, victim, gust, killSpell);

function killStunned(
  game: ReturnType<typeof makeGame>,
  target: CardInstanceId,
  options: { seat?: Seat; accept?: boolean } = {},
) {
  const seat = options.seat ?? "p1";
  game.play(killSpell.id, { seat });
  if (game.state.pendingDecision !== null) game.decide([target]);
  driveWith(game, (decision) => {
    if (decision.kind === "yesNo") {
      const choices = (decision.options as readonly boolean[] | undefined) ?? [true, false];
      const wanted = options.accept ?? true;
      return choices.includes(wanted) ? wanted : choices[0]!;
    }
    if (decision.kind === "chooseObjects") {
      const options = decision.options as readonly CardInstanceId[];
      return [options.includes(target) ? target : options[0]!];
    }
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
}

describe("Solari Shrine: When you kill a stunned enemy unit, you may exhaust this to draw 1.", () => {
  it("is registered with the optional exhaust-self draw trigger", () => {
    expect(CARD_SCRIPTS["Solari Shrine"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: {
        event: "unitKilled",
        killer: "you",
        filter: { type: "unit", controller: "enemy", stunned: true },
      },
      optional: true,
      cost: { exhaustSelf: true },
      effect: { kind: "draw", amount: 1 },
    });
  });

  it("offers the optional exhaust to draw 1, and pays it when accepted", () => {
    const game = makeGame(
      {
        p1: { hand: [killSpell.id], base: [shrine.id], mainDeck: [gust.id, gust.id] },
        p2: { base: [victim.id] },
      },
      defs,
      [killScript],
    );
    const [shrineId] = namedIn(game, "p1", "base", shrine.id);
    const [enemy] = namedIn(game, "p2", "base", victim.id);
    game.edit((draft) => {
      draft.cards[enemy!]!.stunned = true;
    });
    killStunned(game, enemy!, { accept: true });
    expect(game.state.cards[shrineId!]!.exhausted).toBe(true);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "trash", victim.id)).toHaveLength(1);
  });

  it("draws nothing and stays ready when declined", () => {
    const game = makeGame(
      {
        p1: { hand: [killSpell.id], base: [shrine.id], mainDeck: [gust.id, gust.id] },
        p2: { base: [victim.id] },
      },
      defs,
      [killScript],
    );
    const [shrineId] = namedIn(game, "p1", "base", shrine.id);
    const [enemy] = namedIn(game, "p2", "base", victim.id);
    game.edit((draft) => {
      draft.cards[enemy!]!.stunned = true;
    });
    killStunned(game, enemy!, { accept: false });
    expect(game.state.cards[shrineId!]!.exhausted).toBe(false);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(0);
  });

  it("does not trigger on a non-stunned enemy or when the enemy kills the unit", () => {
    const noStun = makeGame(
      {
        p1: { hand: [killSpell.id], base: [shrine.id], mainDeck: [gust.id, gust.id] },
        p2: { base: [victim.id] },
      },
      defs,
      [killScript],
    );
    const [readyShrine] = namedIn(noStun, "p1", "base", shrine.id);
    const [plain] = namedIn(noStun, "p2", "base", victim.id);
    killStunned(noStun, plain!, { accept: true });
    expect(noStun.state.cards[readyShrine!]!.exhausted).toBe(false);
    expect(namedIn(noStun, "p1", "hand", gust.id)).toHaveLength(0);

    const enemyKills = makeGame(
      {
        p1: { base: [shrine.id], mainDeck: [gust.id, gust.id] },
        p2: { hand: [killSpell.id], base: [victim.id] },
      },
      defs,
      [killScript],
    );
    const [enemyShrine] = namedIn(enemyKills, "p1", "base", shrine.id);
    const [enemyVictim] = namedIn(enemyKills, "p2", "base", victim.id);
    enemyKills.edit((draft) => {
      draft.cards[enemyVictim!]!.stunned = true;
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    killStunned(enemyKills, enemyVictim!, { seat: "p2", accept: true });
    expect(enemyKills.state.cards[enemyShrine!]!.exhausted).toBe(false);
    expect(namedIn(enemyKills, "p1", "hand", gust.id)).toHaveLength(0);
  });

  it("does not draw when the Shrine is already exhausted", () => {
    const game = makeGame(
      {
        p1: { hand: [killSpell.id], base: [shrine.id], mainDeck: [gust.id, gust.id] },
        p2: { base: [victim.id] },
      },
      defs,
      [killScript],
    );
    const [used] = namedIn(game, "p1", "base", shrine.id);
    const [enemy] = namedIn(game, "p2", "base", victim.id);
    game.edit((draft) => {
      draft.cards[enemy!]!.stunned = true;
      draft.cards[used!]!.exhausted = true;
    });
    killStunned(game, enemy!, { accept: true });
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(0);
    resolveAll(game);
  });
});
