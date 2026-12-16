import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  becomeField,
  defsOf,
  driveWith,
  free,
  makeGame,
  namedIn,
  probeSpell,
  resolveAll,
  settle,
  type Game,
} from "./helpers";

const library = free("Forgotten Library");
const poro = free("Daring Poro");
const expensive = probeSpell(
  "forgotten-expensive",
  "Forgotten Expensive",
  { kind: "gainXp", amount: 0 },
  {
    energyCost: 4,
  },
);
const cheap = probeSpell(
  "forgotten-cheap",
  "Forgotten Cheap",
  { kind: "gainXp", amount: 0 },
  {
    energyCost: 0,
  },
);
const defs = defsOf(library, poro, expensive.def, cheap.def);

function stage(
  controller: "p1" | "p2" | null,
  seat: "p1" | "p2" = "p1",
  spellId = expensive.def.id,
) {
  const game = makeGame(
    {
      p1: {
        hand: seat === "p1" ? [spellId] : [],
        mainDeck: Array<string>(5).fill(poro.id),
      },
      p2: {
        hand: seat === "p2" ? [spellId] : [],
        mainDeck: Array<string>(5).fill(poro.id),
      },
    },
    defs,
    [expensive.script, cheap.script],
  );
  becomeField(game, 0, "Forgotten Library", controller);
  game.edit((draft) => {
    draft.runePools.p1.energy = 4;
    draft.runePools.p2.energy = 4;
  });
  if (seat === "p2") {
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
      draft.turn.phase = "main";
    });
  }
  return game;
}

function predictDecisions(game: Game) {
  const asked: string[][] = [];
  game.play(expensive.def.id, { seat: game.state.turn.turnPlayer });
  driveWith(game, (decision) => {
    if (decision.kind === "chooseObjects") {
      asked.push([...(decision.options as readonly string[])]);
      return [];
    }
    if (decision.kind === "yesNo") return true;
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
  return asked;
}

describe("Forgotten Library: While you control this battlefield, when you play a spell, if you spent [4] or more Energy, [Predict].", () => {
  it("is registered with the battlefield-control condition, paid cost and Predict 1", () => {
    expect(CARD_SCRIPTS["Forgotten Library"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        player: "you",
        filter: { type: "spell", paidCost: { op: "gte", value: 4 } },
        condition: { kind: "source", filter: { type: "battlefield", controller: "friendly" } },
      },
      effect: { kind: "predict", amount: 1 },
    });
  });

  it("predicts 1 when its controller plays a spell that costs 4 or more Energy", () => {
    const game = stage("p1");
    const decisions = predictDecisions(game);
    expect(decisions).toHaveLength(1);
    expect(decisions[0]).toHaveLength(1);
    resolveAll(game);
    expect(namedIn(game, "p2", "trash", poro.id)).toHaveLength(0);
  });

  it("does not trigger for a cheap spell", () => {
    const game = stage("p1", "p1", cheap.def.id);
    game.play(cheap.def.id);
    settle(game);
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    expect(game.state.chain.items).toHaveLength(0);
  });

  it("does not trigger when the opponent controls the battlefield", () => {
    const game = stage("p2", "p1");
    game.play(expensive.def.id);
    settle(game);
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
  });

  it("triggers for the player who actually controls the battlefield", () => {
    const game = stage("p2", "p2");
    const decisions = predictDecisions(game);
    expect(decisions).toHaveLength(1);
  });
});
