import { describe, expect, it } from "vitest";
import {
  DEFAULT_RULES,
  hasKeyword,
  hashState,
  legalIntents,
  type CardDefinition,
} from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  driveWith,
  free,
  handToTrash,
  makeGame,
  namedIn,
  resolveAll,
  type Game,
} from "./helpers";

const providers = DEFAULT_RULES.effectProviders;
const kennen = free("Kennen - Storm of Shuriken");
const poro = free("Daring Poro");
const gust = free("Gust");
const flowSpell: CardDefinition = {
  id: "test-spell",
  name: "Test Spell",
  type: "spell",
  domains: ["chaos"],
  energyCost: 2,
  powerCost: [],
  tags: [],
  effect: { kind: "draw", amount: 1 },
};
const defs = defsOf(kennen, poro, gust, flowSpell);

function conquer(game: Game) {
  const [unit] = namedIn(game, "p1", "base", kennen.id);
  game.apply({
    type: "standardMove",
    seat: "p1",
    unitIds: [unit!],
    destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
  });
  game.apply({ type: "passFocus", seat: "p1" });
  game.apply({ type: "passFocus", seat: "p2" });
  return unit!;
}

describe("Kennen - Storm of Shuriken: When you play me, [Burn 2]. When I conquer, give a spell in your trash [Flow] equal to its cost this turn.", () => {
  it("is registered with Burn 2 on play and the conquer Flow grant", () => {
    expect(CARD_SCRIPTS["Kennen - Storm of Shuriken"]!.abilities).toMatchObject([
      {
        kind: "triggered",
        trigger: { event: "cardPlayed", filter: { self: true } },
        effect: { kind: "burn", amount: 2 },
      },
      {
        kind: "triggered",
        trigger: { event: "scored", method: "conquer", filter: { self: true } },
        effect: {
          kind: "sequence",
          steps: [
            {
              kind: "choose",
              filter: { type: "spell", controller: "friendly", zone: "trash" },
            },
            {
              kind: "grantKeyword",
              keyword: "flow",
              value: { printedCost: true },
              duration: "thisTurn",
            },
          ],
        },
      },
    ]);
  });

  it("burns the top 2 cards of your Main Deck when played", () => {
    const game = makeGame(
      {
        p1: { hand: [kennen.id], mainDeck: Array<string>(5).fill(poro.id) },
      },
      defs,
    );
    game.play(kennen.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "trash", poro.id)).toHaveLength(2);
    expect(namedIn(game, "p1", "mainDeck", poro.id)).toHaveLength(3);
  });

  it("grants [Flow] equal to the printed cost to a chosen spell in your trash and lets you play it for that cost", () => {
    const game = makeGame(
      {
        p1: {
          base: [kennen.id],
          hand: [flowSpell.id],
          mainDeck: Array<string>(4).fill(gust.id),
        },
      },
      defs,
    );
    const [card] = namedIn(game, "p1", "hand", flowSpell.id);
    const inTrash = handToTrash(game, card!, "p1");
    expect(
      legalIntents(game.state, "p1", game.defs).filter(
        (intent) => intent.type === "playCard" && intent.cardId === inTrash,
      ),
    ).toHaveLength(0);

    conquer(game);
    if (game.state.pendingDecision !== null) {
      expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
      game.decide([inTrash]);
    }
    resolveAll(game);
    expect(hasKeyword(game.state, game.defs, inTrash, "flow", providers)).toBe(true);
    game.edit((draft) => {
      draft.runePools.p1.energy = 2;
    });
    expect(
      legalIntents(game.state, "p1", game.defs).some(
        (intent) => intent.type === "playCard" && intent.cardId === inTrash,
      ),
    ).toBe(true);
    game.apply({ type: "playCard", seat: "p1", cardId: inTrash });
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(0);
    // Played via Flow, the spell is banished when it leaves the Chain.
    expect(namedIn(game, "p1", "trash", flowSpell.id)).toHaveLength(0);
    expect(namedIn(game, "p1", "banishment", flowSpell.id)).toHaveLength(1);
  });

  it("does nothing when there is no spell in your trash and ignores the opponent's trash", () => {
    const enemySpell: CardDefinition = { ...flowSpell, id: "enemy-spell", name: "Enemy Spell" };
    const withEnemy = defsOf(kennen, poro, gust, flowSpell, enemySpell);
    const game = makeGame(
      {
        p1: { base: [kennen.id], mainDeck: Array<string>(4).fill(gust.id) },
        p2: { hand: [enemySpell.id], mainDeck: Array<string>(4).fill(gust.id) },
      },
      withEnemy,
    );
    const [enemy] = namedIn(game, "p2", "hand", enemySpell.id);
    const trashed = handToTrash(game, enemy!, "p2");
    conquer(game);
    resolveAll(game);
    expect(game.state.cards[trashed]!.defId).toBe(enemySpell.id);
    expect(hasKeyword(game.state, game.defs, trashed, "flow", providers)).toBe(false);
  });

  it("replays to the same state", () => {
    const run = () => {
      const game = makeGame(
        {
          p1: {
            base: [kennen.id],
            hand: [flowSpell.id],
            mainDeck: Array<string>(4).fill(gust.id),
          },
        },
        defs,
      );
      const [card] = namedIn(game, "p1", "hand", flowSpell.id);
      handToTrash(game, card!, "p1");
      conquer(game);
      driveWith(game, (decision) => {
        if (decision.kind === "chooseObjects") {
          return [(decision.options as readonly string[])[0]!];
        }
        if (decision.kind === "yesNo") return true;
        throw new Error(`Unexpected ${decision.kind}`);
      });
      resolveAll(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
