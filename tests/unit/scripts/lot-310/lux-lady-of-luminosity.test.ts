import { describe, expect, it } from "vitest";
import {
  applyIntent,
  hashState,
  HIDDEN_DEF_ID,
  isHandle,
  projectState,
  type IntentInput,
} from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { baseOf, def, defsOf, exhaust, handOf, makeGame, resolveAll, type Game } from "./helpers";

const lux = def("Lux - Lady of Luminosity");
const spark = def("Final Spark");
const cleave = def("Cleave");
const sergeant = def("Vanguard Sergeant");
const rune = def("Fury Rune");
const bodyRune = def("Body Rune");
const honed = def("Master Yi - Honed");
const defs = defsOf(lux, spark, cleave, honed, sergeant, rune, bodyRune);

function expensive(game: Game) {
  const runes = baseOf(game, "p1");
  game.play(spark.id, { payWith: runes.map((id) => exhaust(id)) });
  resolveAll(game);
}

describe("Lux - Lady of Luminosity: When you play a spell that costs 5 or more, draw 1.", () => {
  it("is registered in the legend zone", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Lux - Lady of Luminosity")).toBe(true);
  });

  it("draws 1 when its controller plays a spell costing 5 or more", () => {
    const game = makeGame(
      {
        p1: {
          legend: lux.id,
          hand: [spark.id],
          mainDeck: [sergeant.id],
          runes: Array<string>(8).fill(rune.id),
        },
        p2: { base: [sergeant.id] },
      },
      defs,
    );
    expensive(game);
    expect(handOf(game, "p1").map((id) => game.state.cards[id]!.defId)).toEqual([sergeant.id]);
  });

  it("does not trigger on a spell costing 4 or less", () => {
    const game = makeGame(
      {
        p1: {
          legend: lux.id,
          hand: [cleave.id],
          mainDeck: [sergeant.id],
          runes: [rune.id],
        },
        p2: { base: [sergeant.id] },
      },
      defs,
    );
    game.play(cleave.id, { payWith: baseOf(game, "p1").map((id) => exhaust(id)) });
    resolveAll(game);
    expect(handOf(game, "p1")).toEqual([]);
  });

  it("does not trigger when the opponent plays the expensive spell", () => {
    const game = makeGame(
      {
        p1: { legend: lux.id, base: [sergeant.id], mainDeck: [sergeant.id] },
        p2: { hand: [spark.id], runes: Array<string>(8).fill(rune.id) },
      },
      defs,
    );
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    game.play(spark.id, { payWith: baseOf(game, "p2").map((id) => exhaust(id)) });
    resolveAll(game);
    expect(game.state.players.p1.hand).toEqual([]);
  });

  it("does not trigger on a unit costing 5 or more", () => {
    const game = makeGame(
      {
        p1: {
          legend: lux.id,
          hand: [honed.id],
          mainDeck: [sergeant.id],
          runes: Array<string>(8).fill(bodyRune.id),
        },
        p2: { base: [sergeant.id] },
      },
      defs,
    );
    const runes = baseOf(game, "p1");
    game.play(honed.id, {
      payWith: [
        ...runes.slice(0, 7).map((id) => exhaust(id)),
        { runeId: runes[7]!, ability: "recycle" as const },
      ],
    });
    resolveAll(game);
    expect(handOf(game, "p1")).toEqual([]);
  });

  it("keeps the drawn card hidden from the opponent", () => {
    const game = makeGame(
      {
        p1: {
          legend: lux.id,
          hand: [spark.id],
          mainDeck: [sergeant.id],
          runes: Array<string>(8).fill(rune.id),
        },
        p2: { base: [sergeant.id] },
      },
      defs,
    );
    expensive(game);
    const view = projectState(game.state, "p2");
    expect(view.players.p1.hand).toHaveLength(1);
    const handle = view.players.p1.hand[0]!;
    expect(isHandle(handle)).toBe(true);
    expect(view.cards[handle]).toMatchObject({ defId: HIDDEN_DEF_ID });
    expect(Object.hasOwn(view.cards, game.state.players.p1.hand[0]!)).toBe(false);
  });

  it("replays from the intent log to the same state", () => {
    const game = makeGame(
      {
        p1: {
          legend: lux.id,
          hand: [spark.id],
          mainDeck: [sergeant.id],
          runes: Array<string>(8).fill(rune.id),
        },
        p2: { base: [sergeant.id] },
      },
      defs,
    );
    const initial = game.state;
    const intents: IntentInput[] = [];
    intents.push(
      game.play(spark.id, { payWith: baseOf(game, "p1").map((id) => exhaust(id)) }).intent,
    );
    for (let guard = 0; game.state.chain.items.length > 0 && guard < 20; guard++) {
      const seat = game.state.chain.priority!;
      intents.push(game.apply({ type: "passPriority", seat }).intent);
    }
    let replayed = initial;
    for (const intent of intents) replayed = applyIntent(replayed, intent, game.defs).state;
    expect(hashState(replayed)).toBe(hashState(game.state));
  });
});
