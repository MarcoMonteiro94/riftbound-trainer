import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, type CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  becomeField,
  defsOf,
  driveWith,
  free,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
  settle,
  type Game,
} from "./helpers";

const ivern = free("Ivern - Nurturer");
const poro = free("Daring Poro");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(ivern, poro, sergeant, gust);
const providers = DEFAULT_RULES.effectProviders;

function driveBuff(game: Game, targetId: string, pickedTags: string[]) {
  let picked = false;
  driveWith(game, (decision) => {
    if (decision.kind === "chooseObjects") {
      const options = decision.options as readonly CardInstanceId[];
      if (!picked) {
        picked = true;
        return [
          options.find(
            (id) =>
              pickedTags.includes(game.state.cards[id]!.defId) ||
              game.state.cards[id]!.defId === poro.id,
          ) ?? options[0]!,
        ];
      }
      return [targetId];
    }
    if (decision.kind === "orderItems") return decision.options as string[];
    if (decision.kind === "yesNo") return true;
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
}

describe("Ivern - Nurturer: When you play me or hold, look at top 3; may reveal a unit and draw it; recycle rest; if Bird/Cat/Dog/Poro, Buff a friendly unit.", () => {
  it("is registered with the play and hold triggers and the reflexive buff", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Ivern - Nurturer")).toBe(true);
    expect(CARD_SCRIPTS["Ivern - Nurturer"]!.abilities).toMatchObject([
      {
        kind: "triggered",
        trigger: { event: "cardPlayed", filter: { self: true } },
        effect: { kind: "sequence" },
      },
      {
        kind: "triggered",
        trigger: { event: "scored", method: "hold", filter: { self: true } },
        effect: { kind: "sequence" },
      },
    ]);
    expect(JSON.stringify(CARD_SCRIPTS["Ivern - Nurturer"])).toContain('"kind":"doThis"');
  });

  it("draws a Poro and buffs a friendly unit", () => {
    const game = makeGame(
      {
        p1: {
          hand: [ivern.id],
          base: [sergeant.id],
          mainDeck: [poro.id, gust.id, sergeant.id, gust.id, gust.id],
        },
        p2: { mainDeck: Array<string>(5).fill(gust.id) },
      },
      defs,
    );
    const [friendly] = namedIn(game, "p1", "base", sergeant.id);
    game.edit((draft) => {
      draft.runePools.p1.energy = 5;
      draft.runePools.p1.power.calm = 1;
    });
    game.play(ivern.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    driveBuff(game, friendly!, [poro.id]);
    expect(namedIn(game, "p1", "hand", poro.id)).toHaveLength(1);
    expect(game.state.cards[friendly!]!.counters).toMatchObject({ buff: 1 });
    expect(getMight(game.state, game.defs, friendly!, providers)).toBe(5);
  });

  it("does not buff when the revealed unit has none of the tags", () => {
    const game = makeGame(
      {
        p1: {
          hand: [ivern.id],
          base: [sergeant.id],
          mainDeck: [sergeant.id, gust.id, poro.id, gust.id, gust.id],
        },
        p2: { mainDeck: Array<string>(5).fill(gust.id) },
      },
      defs,
    );
    const [friendly] = namedIn(game, "p1", "base", sergeant.id);
    game.edit((draft) => {
      draft.runePools.p1.energy = 5;
      draft.runePools.p1.power.calm = 1;
    });
    game.play(ivern.id);
    settle(game);
    const options = game.state.pendingDecision!.options as readonly CardInstanceId[];
    const revealed = options.find((id) => game.state.cards[id]!.defId === sergeant.id)!;
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [revealed];
      if (decision.kind === "orderItems") return decision.options as string[];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "hand", sergeant.id)).toHaveLength(1);
    expect(game.state.cards[friendly!]!.counters?.buff ?? 0).toBe(0);
  });

  it("does not buff when the player declines to reveal", () => {
    const game = makeGame(
      {
        p1: {
          hand: [ivern.id],
          base: [sergeant.id],
          mainDeck: [poro.id, gust.id, sergeant.id, gust.id, gust.id],
        },
        p2: { mainDeck: Array<string>(5).fill(gust.id) },
      },
      defs,
    );
    const [friendly] = namedIn(game, "p1", "base", sergeant.id);
    game.edit((draft) => {
      draft.runePools.p1.energy = 5;
      draft.runePools.p1.power.calm = 1;
    });
    game.play(ivern.id);
    settle(game);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [];
      if (decision.kind === "orderItems") return decision.options as string[];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "hand", poro.id)).toHaveLength(0);
    expect(game.state.cards[friendly!]!.counters?.buff ?? 0).toBe(0);
  });

  it("offers only friendly units to Buff, not enemy units", () => {
    const game = makeGame(
      {
        p1: {
          hand: [ivern.id],
          base: [sergeant.id],
          mainDeck: [poro.id, gust.id, sergeant.id, gust.id, gust.id],
        },
        p2: { base: [poro.id], mainDeck: Array<string>(5).fill(gust.id) },
      },
      defs,
    );
    const [friendly] = namedIn(game, "p1", "base", sergeant.id);
    const [enemy] = namedIn(game, "p2", "base", poro.id);
    game.edit((draft) => {
      draft.runePools.p1.energy = 5;
      draft.runePools.p1.power.calm = 1;
    });
    game.play(ivern.id);
    settle(game);
    let buffOptions: readonly CardInstanceId[] = [];
    let seen = 0;
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") {
        seen += 1;
        const options = decision.options as readonly CardInstanceId[];
        if (seen === 1) return [options.find((id) => game.state.cards[id]!.defId === poro.id)!];
        buffOptions = [...options];
        return [friendly!];
      }
      if (decision.kind === "orderItems") return decision.options as string[];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(buffOptions).toContain(friendly!);
    expect(buffOptions).not.toContain(enemy!);
    expect(game.state.cards[enemy!]!.counters?.buff ?? 0).toBe(0);
  });

  it("triggers when it holds its battlefield", () => {
    const game = makeGame(
      {
        p1: {
          base: [ivern.id, sergeant.id],
          mainDeck: [poro.id, gust.id, sergeant.id, gust.id, gust.id],
        },
        p2: { mainDeck: Array<string>(5).fill(gust.id) },
      },
      defs,
    );
    becomeField(game, 0, "Vanguard Sergeant", "p1");
    const [mine] = namedIn(game, "p1", "base", ivern.id);
    const [friendly] = namedIn(game, "p1", "base", sergeant.id);
    placeAt(game, 0, "p1", [mine!]);
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    game.apply({ type: "endTurn", seat: "p2" });
    settle(game);
    driveBuff(game, friendly!, [poro.id]);
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", poro.id)).toHaveLength(1);
    expect(game.state.cards[friendly!]!.counters).toMatchObject({ buff: 1 });
  });
});
