import { describe, expect, it } from "vitest";
import { findCatalogCard, hasRulesScript, cardRulesSupport } from "@/lib/sim/cards";
import { CARD_OVERRIDES, toCardDefinition } from "@/lib/sim/cards/to-card-definition";
import {
  applyIntent,
  createGame,
  hashState,
  legalIntents,
  replay,
  SEATS,
  type CardDefinition,
  type CardDefinitionMap,
  type CardInstanceId,
  type GameState,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import { DECK_DEFS } from "@/lib/sim/client/fixtures/decks";
import { BASIC_RUNE_SCRIPTS } from "@/lib/sim/scripts/cards";
import { IMPERIAL_DECREE } from "@/lib/sim/scripts/cards/imperial-decree";
import { INCINERATE } from "@/lib/sim/scripts/cards/incinerate";
import { scenario } from "./harness";

const def = (name: string): CardDefinition =>
  toCardDefinition(findCatalogCard(name)!, CARD_OVERRIDES, {});
const free = (name: string): CardDefinition => ({ ...def(name), energyCost: 0, powerCost: [] });

const imperial = free("Imperial Decree");
const incinerate = free("Incinerate");
const sergeant = free("Vanguard Sergeant");

/** A test-only spell: "[Action]. Prevent the next 2 damage to a unit this turn." */
const ward: CardDefinition = {
  id: "ward",
  name: "Ward Test",
  type: "spell",
  domains: ["fury"],
  energyCost: 0,
  powerCost: [],
  tags: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "target" },
      { kind: "prevent", target: { bound: "target" }, amount: 2 },
    ],
  },
};

const scripts = [...BASIC_RUNE_SCRIPTS, IMPERIAL_DECREE, INCINERATE];
const defs: CardDefinitionMap = Object.fromEntries(
  [imperial, incinerate, sergeant, ward].map((card) => [card.id, card]),
);

type Game = ReturnType<typeof scenario>;

const named = (game: Game, seat: Seat, zone: "hand" | "base", defId: string) =>
  game.state.players[seat][zone].filter((id) => game.state.cards[id]!.defId === defId);

function placeAt(game: Game, index: 0 | 1, seat: Seat, ids: readonly CardInstanceId[]) {
  game.edit((draft) => {
    for (const side of ["p1", "p2"] as const) {
      draft.players[side].base = draft.players[side].base.filter((id) => !ids.includes(id));
    }
    draft.battlefields[index]!.units.push(...ids);
    draft.battlefields[index]!.controller = seat;
  });
}

function drive(game: Game, pick: (decision: NonNullable<GameState["pendingDecision"]>) => unknown) {
  for (let guard = 0; guard < 80; guard++) {
    const decision = game.state.pendingDecision;
    if (decision !== null) {
      game.decide(pick(decision));
      continue;
    }
    if (game.state.chain.items.length > 0) {
      game.passBoth();
      continue;
    }
    return;
  }
  throw new Error("The game did not settle");
}

const chooseFirst = (decision: NonNullable<GameState["pendingDecision"]>): unknown => {
  if (decision.kind === "chooseObjects") {
    const options = decision.options as readonly CardInstanceId[];
    const params = decision.params as { min?: number; max?: number } | undefined;
    return options.slice(0, Math.max(params?.min ?? 0, Math.min(params?.max ?? 1, 1)));
  }
  if (decision.kind === "yesNo") return true;
  if (decision.kind === "orderItems") return [...(decision.options as readonly string[])];
  throw new Error(`Unexpected decision ${decision.kind}`);
};

const pickTarget =
  (target: CardInstanceId) => (decision: NonNullable<GameState["pendingDecision"]>) => {
    if (decision.kind === "chooseObjects") return [target];
    return chooseFirst(decision);
  };

describe("Imperial Decree: script registration", () => {
  it("is registered and marked Trainer-ready", () => {
    expect(hasRulesScript("Imperial Decree")).toBe(true);
    expect(cardRulesSupport(findCatalogCard("Imperial Decree")!)).toBe(true);
  });
});

describe("Imperial Decree: delayed damage trigger binds the damaged unit", () => {
  it("kills only the unit that took damage, through the Chain", () => {
    const game = scenario(
      {
        p1: { hand: [imperial.id, incinerate.id] },
        p2: { base: [sergeant.id, sergeant.id] },
      },
      defs,
      scripts,
    );
    const [victim, bystander] = named(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [victim!]);
    placeAt(game, 1, "p2", [bystander!]);

    game.play(imperial.id);
    drive(game, chooseFirst);
    expect(game.state.delayed).toHaveLength(1);

    game.play(incinerate.id);
    // Incinerate asks for its target when finalized, then deals 2 damage.
    expect(game.state.pendingDecision?.kind).toBe("chooseObjects");
    game.decide([victim!]);
    game.passBoth();
    expect(game.state.cards[victim!]!.damage).toBe(2);
    // The trigger is on the Chain, not resolved inline.
    expect(game.state.cards[victim!]).toBeDefined();
    expect(game.state.chain.items.some((item) => item.origin === "triggered")).toBe(true);

    game.passBoth();
    expect(game.state.cards[victim!]).toBeUndefined();
    expect(game.state.cards[bystander!]).toBeDefined();
    expect(
      game.state.players.p2.trash.some((id) => game.state.cards[id]?.defId === sergeant.id),
    ).toBe(true);
    // It triggers on every unit that takes damage this turn, not only once.
    expect(game.state.delayed).toHaveLength(1);
  });

  it("does not trigger when damage is fully prevented", () => {
    const game = scenario(
      {
        p1: { hand: [imperial.id, ward.id, incinerate.id] },
        p2: { base: [sergeant.id] },
      },
      defs,
      scripts,
    );
    const [victim] = named(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [victim!]);

    game.play(imperial.id);
    drive(game, chooseFirst);

    game.play(ward.id);
    drive(game, pickTarget(victim!));
    expect(game.state.replacements).toHaveLength(1);

    game.play(incinerate.id);
    drive(game, pickTarget(victim!));
    // 438.4: fully prevented damage is not dealt at all.
    expect(game.state.cards[victim!]).toBeDefined();
    expect(game.state.cards[victim!]!.damage).toBe(0);
    expect(game.state.chain.items).toEqual([]);
    expect(game.state.delayed).toHaveLength(1);
  });
});

describe("Imperial Decree: deterministic replay", () => {
  const probe: CardDefinition = {
    id: "probe-unit",
    name: "Probe Unit",
    type: "unit",
    domains: ["fury"],
    energyCost: 0,
    powerCost: [],
    might: 3,
    tags: [],
  };
  const ping: CardDefinition = {
    id: "ping",
    name: "Ping",
    type: "spell",
    domains: ["fury"],
    energyCost: 0,
    powerCost: [],
    tags: [],
    effect: {
      kind: "sequence",
      steps: [
        { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "target" },
        { kind: "deal", target: { bound: "target" }, amount: 1 },
      ],
    },
  };

  it("replays a match using Imperial Decree to the same final hash", () => {
    const replayDefs: CardDefinitionMap = {
      ...DECK_DEFS,
      ...defs,
      [probe.id]: probe,
      [ping.id]: ping,
    };
    const deck = {
      legend: "a-legend",
      champion: "a-champion",
      mainDeck: [
        ...Array(8).fill(probe.id),
        ...Array(8).fill(imperial.id),
        ...Array(8).fill(ping.id),
      ],
      runeDeck: Array(12).fill("a-rune-fury"),
      battlefields: ["a-bf-1", "a-bf-2", "a-bf-3"],
    };
    const config = { seed: 366, mode: "duel" as const, players: { p1: deck, p2: deck } };
    let state = createGame(config, replayDefs);
    const log: IntentInput[] = [];
    const wanted = [probe.id, imperial.id, ping.id];
    const played = new Set<string>();
    for (let step = 0; step < 600; step += 1) {
      const options = SEATS.flatMap((seat) =>
        legalIntents(state, seat, replayDefs).filter((intent) => intent.type !== "concede"),
      );
      const desired = wanted
        .filter((defId) => !played.has(defId))
        .flatMap((defId) =>
          options.filter(
            (intent) =>
              intent.type === "playCard" &&
              state.cards[intent.cardId as CardInstanceId]?.defId === defId,
          ),
        )[0];
      const pick =
        options.find((intent) => intent.type === "decide") ??
        options.find((intent) => intent.type === "mulligan") ??
        options.find((intent) => intent.type === "startGame") ??
        desired ??
        options.find((intent) => intent.type === "passPriority") ??
        options.find((intent) => intent.type === "endTurn");
      if (!pick) break;
      log.push(pick);
      const playedDefId =
        pick.type === "playCard" ? state.cards[pick.cardId as CardInstanceId]?.defId : undefined;
      state = applyIntent(state, pick, replayDefs).state;
      if (playedDefId !== undefined) played.add(playedDefId);
      if (
        played.size === wanted.length &&
        state.chain.items.length === 0 &&
        state.pendingDecision === null
      ) {
        break;
      }
    }
    expect(played.size).toBe(wanted.length);
    const once = replay(config, log, replayDefs);
    const twice = replay(config, log, replayDefs);
    expect(hashState(once.state)).toBe(hashState(state));
    expect(hashState(twice.state)).toBe(hashState(once.state));
  });
});
