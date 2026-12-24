/**
 * #1437: o bot escolhe o destino de um movimento pelo que ganha ou perde em
 * cada campo (Might dos dois lados, quem controla), não por sorteio.
 */
import { describe, expect, it } from "vitest";
import { botInput, botRng, createHeuristicBot, heuristicBot, type Bot } from "@/lib/sim/ai";
import { EASY_NOISE, EASY_WEIGHTS } from "@/lib/sim/ai/levels";
import type { CardDefinition, CardInstanceId } from "@/lib/sim/engine";
import {
  def,
  defsOf,
  dummy,
  free,
  makeGame,
  namedIn,
  placeAt,
  type Game,
} from "../scripts/lot-487/helpers";

type Where = "base" | 0 | 1;
/** `[dono, Might, onde]`; `"field"` sem ninguém fica sem controlador. */
type Placed = readonly ["p1" | "p2", number, Where];

const wind = free("Ride The Wind");
const charm = free("Charm");
const tentacles = free("Tricksy Tentacles");
const lair = def("Vilemaw's Lair");

/** A carta na mão de p1, as unidades no lugar e o destino perguntado; `moved` são os índices. */
function asked(
  spell: CardDefinition,
  placed: readonly Placed[],
  moved: readonly number[],
  options: { readonly lairAt?: 0 | 1; readonly controllers?: Record<number, "p1" | "p2"> } = {},
) {
  const units = placed.map(([, might], index) => dummy(`unit${index}`, might));
  const setup = (seat: "p1" | "p2") =>
    placed.flatMap(([owner], index) => (owner === seat ? [units[index]!.id] : []));
  const game = makeGame(
    { p1: { hand: [spell.id], base: setup("p1") }, p2: { base: setup("p2") } },
    defsOf(spell, lair, ...units),
  );
  const ids = placed.map(
    ([owner], index) => namedIn(game, owner, "base", units[index]!.id)[0] as CardInstanceId,
  );
  placed.forEach(([owner, , where], index) => {
    if (where !== "base") placeAt(game, where, owner, [ids[index]!]);
  });
  game.edit((draft) => {
    for (const [index, seat] of Object.entries(options.controllers ?? {})) {
      const field = draft.battlefields[Number(index)]!;
      field.controller = seat;
      draft.cards[field.card]!.controller = seat;
    }
    if (options.lairAt !== undefined) {
      draft.cards[draft.battlefields[options.lairAt]!.card]!.defId = lair.id;
    }
  });
  game.play(spell.id);
  // Com um só alvo possível o motor não pergunta.
  if (game.state.pendingDecision?.kind === "chooseObjects") {
    game.decide(moved.map((index) => ids[index]!));
  }
  expect(game.state.pendingDecision?.kind).toBe("chooseLocation");
  return game;
}

function choose(game: Game, bot: Bot = heuristicBot, botSeed = 1): Where {
  const input = botInput(game.state, "p1", game.defs, {
    rng: botRng(botSeed, "p1", game.state.seq),
  });
  const intent = bot.choose(input);
  if (intent.type !== "decide") throw new Error(`bot chose ${intent.type}`);
  if (intent.answer === "base") return "base";
  return intent.answer === game.state.battlefields[0]!.card ? 0 : 1;
}

/** A escolha com várias seeds: sem empate, todas dão o mesmo destino. */
function always(game: Game): Where {
  const answers = new Set(
    Array.from({ length: 12 }, (_, seed) => choose(game, heuristicBot, seed)),
  );
  expect([...answers]).toHaveLength(1);
  return [...answers][0]!;
}

describe("#1437: Ride The Wind (own unit)", () => {
  it("does not send the only unit of a held battlefield back to the Base", () => {
    expect(always(asked(wind, [["p1", 3, 0]], [0]))).toBe(1);
  });

  it("takes the free battlefield over one where the unit would die", () => {
    const game = asked(
      wind,
      [
        ["p1", 3, "base"],
        ["p2", 6, 1],
      ],
      [0],
    );
    expect(always(game)).toBe(0);
  });

  it("attacks the battlefield it wins instead of the free one", () => {
    const game = asked(
      wind,
      [
        ["p1", 5, "base"],
        ["p2", 2, 1],
      ],
      [0],
    );
    expect(always(game)).toBe(1);
  });

  it("retreats to the Base from a lost fight when the other battlefield is stronger", () => {
    const game = asked(
      wind,
      [
        ["p1", 2, 1],
        ["p2", 6, 1],
        ["p2", 8, 0],
      ],
      [0],
      { controllers: { 1: "p2" } },
    );
    expect(always(game)).toBe("base");
  });

  it("scores Base as not moving under Vilemaw's Lair", () => {
    // Sair do Lair para o campo livre entrega o campo; Base não move ninguém.
    expect(always(asked(wind, [["p1", 3, 0]], [0], { lairAt: 0 }))).toBe("base");
  });
});

describe("#1437: Charm (enemy unit)", () => {
  it("takes the unit off the battlefield it controls and into the Base", () => {
    expect(always(asked(charm, [["p2", 4, 0]], [0]))).toBe("base");
  });

  it("takes the attacker off the bot's battlefield without giving it another", () => {
    const game = asked(
      charm,
      [
        ["p1", 3, 0],
        ["p2", 4, 0],
      ],
      [1],
      { controllers: { 0: "p1" } },
    );
    expect(always(game)).toBe("base");
  });

  it("drags a unit from the Base to where it dies", () => {
    const game = asked(
      charm,
      [
        ["p1", 5, 0],
        ["p2", 2, "base"],
      ],
      [1],
    );
    expect(always(game)).toBe(0);
  });

  it("does not drag it onto a held battlefield it would take", () => {
    const game = asked(
      charm,
      [
        ["p1", 1, 0],
        ["p2", 4, "base"],
      ],
      [1],
    );
    expect(always(game)).toBe(1);
  });
});

describe("#1437: several units in one Move", () => {
  it("sends both enemies to the battlefield where both die", () => {
    const game = asked(
      tentacles,
      [
        ["p1", 9, 1],
        ["p2", 2, 0],
        ["p2", 2, 0],
      ],
      [1, 2],
    );
    expect(always(game)).toBe(1);
  });
});

describe("#1437: Easy still errs", () => {
  const noisy = createHeuristicBot(EASY_WEIGHTS, { noise: EASY_NOISE });
  const picksOf = (game: Game) =>
    new Set(Array.from({ length: 40 }, (_, seed) => choose(game, noisy, seed)));

  it("picks a worse destination for some seeds with the level's noise", () => {
    // Os dois campos rendem: o ocupado (que ganha) mais do que o livre.
    const game = asked(
      wind,
      [
        ["p1", 5, "base"],
        ["p2", 2, 1],
      ],
      [0],
    );
    expect(picksOf(game).size).toBeGreaterThan(1);
  });

  it("never wastes the spell on a destination that gains nothing (#1489)", () => {
    expect([...picksOf(asked(charm, [["p2", 4, 0]], [0]))]).toEqual(["base"]);
  });
});
