/**
 * #1418: quem move escolhe o destino ao jogar (355.4) ou ao pôr o gatilho na
 * Chain (355.5.b), antes de pagar; a Chain mostra o destino aos dois; na
 * resolução o destino que deixou de valer não move a unidade e o resto segue.
 */
import { describe, expect, it } from "vitest";
import {
  DEFAULT_RULES,
  applyIntent,
  legalIntents,
  moveCard,
  projectState,
  type CardDefinition,
  type CardInstanceId,
} from "@/lib/sim/engine";
import { destinationPrompt, moveSummary } from "@/lib/sim/client";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { TOKEN_DEFINITIONS } from "@/lib/sim/cards/tokens";
import {
  answer,
  def,
  defsOf,
  dummy,
  free,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
  setPool,
  type Game,
} from "./lot-487/helpers";

/* ---------------------------------------------------------------- */
/*  A tabela                                                        */
/* ---------------------------------------------------------------- */

/** Todas as cartas com um `move` de destino escolhido. Carta nova: acrescente a linha. */
const CARDS = [
  "Blast Cone",
  "Cataclysm",
  "Charm",
  "Command: Attack",
  "Demon Shade",
  "Dragon's Rage",
  "Imposing Challenger",
  "Maduli the Gatekeeper",
  "Relentless Pursuit",
  "Ride The Wind",
  "Satchel Charge",
  "Shadow Dash",
  "Shuriken Flip",
  "Siren's Song",
  "Skyward Strike",
  "Tricksy Tentacles",
  "Twilight Step",
  "Void Assault",
];

/**
 * Destino perguntado na resolução: só quando quem move é conhecido apenas lá
 * (um passo anterior do próprio efeito escolhe, revela ou cria a unidade, e
 * 355.4 não tem a quem dar destino ao jogar). Cada linha cita o motivo.
 */
const RESOLUTION_EXCEPTIONS: Readonly<Record<string, string>> = {};

interface Found {
  readonly name: string;
  /** As unidades do movimento são conhecidas ao jogar. */
  readonly atPlay: boolean;
}

/** Os `move` com destino escolhido de um script: cada efeito é um programa próprio. */
function movesOf(name: string, script: unknown): Found[] {
  const found: Found[] = [];
  const walk = (node: unknown, known: Set<string>): void => {
    if (Array.isArray(node)) return void node.forEach((child) => walk(child, known));
    if (typeof node !== "object" || node === null) return;
    const step = node as Record<string, unknown>;
    const chooses =
      (step.kind === "choose" && step.when !== "resolution") ||
      step.kind === "split" ||
      step.kind === "chooseEachLocation";
    if (chooses) known.add(String(step.bind));
    if (step.kind === "move" && step.to === "chosen") {
      const units = step.units as "self" | { bound?: string };
      const bound = typeof units === "object" ? units.bound : undefined;
      found.push({ name, atPlay: bound === undefined || known.has(bound) });
      return;
    }
    // Um Reflexive Trigger ou um Delayed escolhem quando eles próprios vão à Chain (355.5.b):
    // veem o que o efeito que os criou já escolheu.
    Object.values(step).forEach((child) => walk(child, known));
  };
  const { effect, abilities } = script as { effect?: unknown; abilities?: unknown[] };
  walk(effect, new Set());
  for (const ability of abilities ?? []) walk(ability, new Set());
  return found;
}

describe("#1418: every card that moves to a chosen destination", () => {
  const sources: [string, unknown][] = [
    ...Object.entries(CARD_SCRIPTS),
    ...Object.values(TOKEN_DEFINITIONS).map((card): [string, unknown] => [card.name, card]),
  ];
  const moves = sources.flatMap(([name, script]) => movesOf(name, script));

  it("is listed (a new one needs a row)", () => {
    expect([...new Set(moves.map((move) => move.name))].sort()).toEqual([...CARDS].sort());
  });

  it("chooses the destination at play time, or is a listed exception", () => {
    const late = [...new Set(moves.filter((move) => !move.atPlay).map((move) => move.name))];
    expect(late.sort()).toEqual(Object.keys(RESOLUTION_EXCEPTIONS).sort());
  });
});

/* ---------------------------------------------------------------- */
/*  Ride The Wind                                                   */
/* ---------------------------------------------------------------- */

const wind = free("Ride The Wind");
const mine = dummy("mine", 3);
const foe = dummy("foe", 3);

const top = (game: Game) => game.state.chain.items.at(-1)!;
const fieldId = (game: Game, index: number) => String(game.state.battlefields[index]!.card);
const whereIs = (game: Game, id: CardInstanceId) => {
  if (game.state.players.p1.base.includes(id) || game.state.players.p2.base.includes(id)) {
    return "base";
  }
  const at = game.state.battlefields.findIndex((bf) => bf.units.includes(id));
  return at < 0 ? "gone" : `field ${at}`;
};
const move = (game: Game, id: CardInstanceId, to: number | "base") =>
  game.edit((draft) => {
    moveCard(
      draft,
      id,
      to === "base"
        ? { zone: "base", seat: draft.cards[id]!.owner }
        : { zone: "battlefield", battlefield: to, slot: "units" },
    );
  });

/** p1 holds `spell`; p1's unit sits in the Base and p2's at battlefield 1. */
function staged(spell: CardDefinition, extra: readonly CardDefinition[] = []) {
  const game = makeGame(
    // Two of each, so the target is a question too.
    { p1: { hand: [spell.id], base: [mine.id, mine.id] }, p2: { base: [foe.id, foe.id] } },
    defsOf(spell, mine, foe, ...extra),
  );
  const [a] = namedIn(game, "p1", "base", mine.id);
  const [b] = namedIn(game, "p2", "base", foe.id);
  placeAt(game, 1, "p2", [b!]);
  return { game, a: a!, b: b! };
}

describe("#1418: Ride The Wind", () => {
  it("asks the destination as it is played and shows it to the opponent", () => {
    const { game, a } = staged(wind);
    game.edit((draft) => {
      draft.cards[a]!.exhausted = true;
    });
    game.play(wind.id);
    game.decide([a]);
    const decision = game.state.pendingDecision!;
    expect(decision.kind).toBe("chooseLocation");
    expect(decision.params).toMatchObject({ move: true, units: [a] });
    // 355.4.a: not where the unit is now (its Base). Nothing is on the Chain or paid yet.
    expect(decision.options).toEqual([fieldId(game, 0), fieldId(game, 1)]);
    expect(game.state.chain.items).toHaveLength(0);
    // The question names the card, still in hand under its id before the play.
    const asked = projectState(game.state, "p1");
    expect(destinationPrompt(asked, game.defs, asked.pendingDecision!)).toBe(
      "Ride The Wind: choose where mine moves",
    );
    // The card is still in hand: the opponent does not learn what it chose to move.
    const hidden = projectState(game.state, "p2").pendingDecision!.params;
    expect(hidden).not.toHaveProperty("units");
    expect(hidden).not.toHaveProperty("source");
    game.decide(fieldId(game, 0));
    expect(top(game).status).toBe("finalized");
    expect(top(game).frame!.destinations).toEqual({ unit: fieldId(game, 0) });
    expect(projectState(game.state, "p2").chain.items.at(-1)!.frame!.destinations).toEqual({
      unit: fieldId(game, 0),
    });
    // The short text both players read on the Chain (band, list and Respond dialog).
    const seen = projectState(game.state, "p2");
    expect(moveSummary(seen, game.defs, seen.chain.items.at(-1)!)).toMatch(/^mine to /);
    resolveAll(game);
    expect(game.state.pendingDecision).toBeNull();
    expect(whereIs(game, a)).toBe("field 0");
    expect(game.state.cards[a]!.exhausted).toBe(false);
  });

  it("a unit already at the destination does not move, and is still readied", () => {
    const { game, a } = staged(wind);
    game.edit((draft) => {
      draft.cards[a]!.exhausted = true;
    });
    game.play(wind.id);
    game.decide([a]);
    game.decide(fieldId(game, 0));
    move(game, a, 0);
    resolveAll(game);
    expect(whereIs(game, a)).toBe("field 0");
    expect(game.state.cards[a]!.exhausted).toBe(false);
  });

  it("a unit that left the board is not moved", () => {
    const { game, a } = staged(wind);
    game.play(wind.id);
    game.decide([a]);
    game.decide(fieldId(game, 0));
    game.edit((draft) => {
      moveCard(draft, a, { zone: "hand", seat: "p1" });
    });
    resolveAll(game);
    expect(game.state.battlefields[0]!.units).toEqual([]);
    expect(game.state.players.p1.base).toHaveLength(1);
  });

  it("Base is offered from Vilemaw's Lair: the Move is negated there, the ready is not (359.3.e.6)", () => {
    const lair = def("Vilemaw's Lair");
    const { game, a } = staged(wind, [lair]);
    game.edit((draft) => {
      draft.cards[draft.battlefields[0]!.card]!.defId = lair.id;
    });
    move(game, a, 0);
    game.edit((draft) => {
      draft.cards[a]!.exhausted = true;
    });
    game.play(wind.id);
    game.decide([a]);
    expect(game.state.pendingDecision!.options).toContain("base");
    game.decide("base");
    resolveAll(game);
    expect(whereIs(game, a)).toBe("field 0");
    expect(game.state.cards[a]!.exhausted).toBe(false);
  });

  it("a destination that is not offered is rejected", () => {
    const { game, a } = staged(wind);
    game.play(wind.id);
    game.decide([a]);
    expect(() => game.decide("base")).toThrow();
  });

  it("legal intents offer every destination, and the bot can finish the play", () => {
    const { game, a } = staged(wind);
    game.play(wind.id);
    game.decide([a]);
    const offers = legalIntents(game.state, "p1", game.defs)
      .filter((intent) => intent.type === "decide")
      .map((intent) => (intent as { answer: unknown }).answer);
    expect(offers).toEqual([fieldId(game, 0), fieldId(game, 1)]);
  });

  it("an item put on the Chain under the old rule asks as it resolves", () => {
    const { game, a } = staged(wind);
    const rules = { ...DEFAULT_RULES, destinationsAtResolution: true as const };
    let state = game.state;
    const apply = (intent: Parameters<typeof applyIntent>[1]) => {
      state = applyIntent(state, intent, game.defs, rules).state;
    };
    apply({
      type: "playCard",
      seat: "p1",
      cardId: namedIn(game, "p1", "hand" as never, wind.id)[0]!,
    });
    const decide = (value: unknown) =>
      apply({
        type: "decide",
        seat: state.pendingDecision!.seat,
        decisionId: state.pendingDecision!.id,
        answer: value,
      });
    decide([a]);
    expect(state.chain.items.at(-1)!.frame!.destinations).toBeUndefined();
    // The deployed engine resumes it with the current rules.
    for (let i = 0; i < 2; i++) {
      state = applyIntent(
        state,
        { type: "passPriority", seat: state.chain.priority! },
        game.defs,
      ).state;
    }
    expect(state.pendingDecision).toMatchObject({ kind: "chooseLocation" });
    state = applyIntent(
      state,
      {
        type: "decide",
        seat: "p1",
        decisionId: state.pendingDecision!.id,
        answer: fieldId(game, 0),
      },
      game.defs,
    ).state;
    expect(state.battlefields[0]!.units).toContain(a);
  });
});

/* ---------------------------------------------------------------- */
/*  Os outros casos                                                 */
/* ---------------------------------------------------------------- */

describe("#1418: the other shapes of the choice", () => {
  it('"up to" with no units asks no destination', () => {
    const tentacles = free("Tricksy Tentacles");
    const { game } = staged(tentacles);
    game.play(tentacles.id);
    answer(game, []);
    expect(game.state.pendingDecision).toBeNull();
    expect(top(game).status).toBe("finalized");
    resolveAll(game);
  });

  it("a single destination is chosen without a question and still shown", () => {
    const charm = free("Charm");
    const { game, b } = staged(charm);
    // p2's unit at battlefield 1: its Base and battlefield 0. Cataclysm below has one.
    game.play(charm.id);
    game.decide([b]);
    expect(game.state.pendingDecision!.options).toEqual(["base", fieldId(game, 0)]);

    const cataclysm = free("Cataclysm");
    const other = staged(cataclysm);
    other.game.play(cataclysm.id);
    other.game.decide([other.a]);
    expect(other.game.state.pendingDecision).toBeNull();
    expect(top(other.game).frame!.destinations).toEqual({ unit: fieldId(other.game, 1) });
    resolveAll(other.game);
    expect(whereIs(other.game, other.a)).toBe("field 1");
  });

  it("a battlefield that stops matching the card is no longer valid (355.4.a)", () => {
    const cataclysm = free("Cataclysm");
    const { game, a, b } = staged(cataclysm);
    game.play(cataclysm.id);
    game.decide([a]);
    move(game, b, "base");
    resolveAll(game);
    expect(whereIs(game, a)).toBe("base");
  });

  it("with nowhere to go at play time, nothing moves later", () => {
    const cataclysm = free("Cataclysm");
    const { game, a, b } = staged(cataclysm);
    move(game, b, "base");
    game.play(cataclysm.id);
    game.decide([a]);
    expect(top(game).frame!.destinations).toEqual({ unit: "" });
    move(game, b, 1);
    resolveAll(game);
    expect(whereIs(game, a)).toBe("base");
  });

  it("Void Assault chooses one destination for each Move", () => {
    const assault = free("Void Assault");
    const { game, a, b } = staged(assault);
    game.play(assault.id);
    game.decide([a]);
    game.decide([b]);
    expect(game.state.pendingDecision!.params).toMatchObject({ units: [a] });
    game.decide(fieldId(game, 0));
    expect(game.state.pendingDecision!.params).toMatchObject({ units: [b] });
    game.decide("base");
    expect(top(game).frame!.destinations).toEqual({ friendly: fieldId(game, 0), enemy: "base" });
    resolveAll(game);
    expect([whereIs(game, a), whereIs(game, b)]).toEqual(["field 0", "base"]);
  });

  it("each [Repeat] execution chooses its own destination (820.2)", () => {
    const repeated: CardDefinition = {
      ...wind,
      id: "repeated-wind",
      keywords: [{ id: "repeat", value: { energy: 0, power: [] } }],
    };
    const { game, a } = staged(repeated);
    game.play(repeated.id);
    game.decide([a]);
    game.decide(fieldId(game, 0));
    answer(game, true);
    game.decide([a]);
    expect(game.state.pendingDecision!.params).toMatchObject({ move: true, execution: 2 });
    game.decide(fieldId(game, 1));
    expect(top(game).frame!.destinations).toEqual({
      unit: fieldId(game, 0),
      "unit#2": fieldId(game, 1),
    });
    resolveAll(game);
    expect(whereIs(game, a)).toBe("field 1");
  });

  it("an activated ability chooses as it is activated (Maduli the Gatekeeper)", () => {
    const maduli = def("Maduli the Gatekeeper");
    const weak = dummy("weak", 1);
    const game = makeGame(
      { p1: { base: [maduli.id] }, p2: { base: [weak.id, weak.id] } },
      defsOf(maduli, weak),
    );
    const units = namedIn(game, "p2", "base", weak.id);
    placeAt(game, 0, "p2", [units[0]!]);
    placeAt(game, 1, "p2", [units[1]!]);
    setPool(game, 0, { chaos: 1 });
    const [source] = namedIn(game, "p1", "base", maduli.id);
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: source!,
      abilityId: "moveToWeakerEnemyBattlefield",
    });
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseLocation" });
    expect(game.state.chain.items).toHaveLength(0);
    game.decide(fieldId(game, 1));
    expect(top(game).frame!.destinations).toEqual({ self: fieldId(game, 1) });
    resolveAll(game);
    expect(whereIs(game, source!)).toBe("field 1");
  });

  it("a trigger chooses as it goes on the Chain (Blast Cone)", () => {
    const cone = free("Blast Cone");
    const { game, b } = staged(cone);
    game.play(cone.id);
    // Blast Cone resolves, then its "When you play this" goes on the Chain.
    for (let i = 0; i < 4 && game.state.pendingDecision === null; i++) game.passBoth();
    if (game.state.pendingDecision!.kind === "yesNo") game.decide(true);
    if (game.state.pendingDecision!.kind === "chooseObjects") game.decide([b]);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseLocation" });
    expect(top(game).status).toBe("pending");
    game.decide(fieldId(game, 0));
    expect(top(game).frame!.destinations).toEqual({ enemy: fieldId(game, 0) });
    // "You may" is asked as it resolves: the destination survives the pause.
    for (let i = 0; i < 6 && game.state.chain.items.length > 0; i++) {
      const decision = game.state.pendingDecision;
      if (decision === null) game.passBoth();
      else {
        expect(decision.kind).toBe("yesNo");
        game.decide(true);
      }
    }
    expect(game.state.pendingDecision).toBeNull();
    expect(whereIs(game, b)).toBe("field 0");
  });

  it("making new choices remakes the destination too (752.1)", () => {
    const rebuttal = free("Mystic Reversal");
    const game = makeGame(
      {
        p1: { hand: [wind.id], base: [mine.id, mine.id] },
        p2: { hand: [rebuttal.id], base: [foe.id, foe.id] },
      },
      defsOf(wind, rebuttal, mine, foe),
    );
    const [b] = namedIn(game, "p2", "base", foe.id);
    const [a] = namedIn(game, "p1", "base", mine.id);
    game.play(wind.id);
    game.decide([a!]);
    game.decide(fieldId(game, 0));
    game.apply({ type: "passPriority", seat: "p1" });
    game.play(rebuttal.id);
    expect(game.state.pendingDecision).toBeNull();
    for (let i = 0; i < 4 && game.state.pendingDecision === null; i++) game.passBoth();
    if (game.state.pendingDecision!.kind === "yesNo") game.decide(true);
    // p2 controls the spell now: "friendly unit" is theirs, and so is the destination.
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p2" });
    game.decide([b!]);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseLocation", seat: "p2" });
    game.decide(fieldId(game, 1));
    expect(top(game).frame!.destinations).toEqual({ unit: fieldId(game, 1) });
    resolveAll(game);
    expect(whereIs(game, b!)).toBe("field 1");
    expect(whereIs(game, a!)).toBe("base");
  });
});
