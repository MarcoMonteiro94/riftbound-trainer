import { describe, expect, it } from "vitest";
import {
  HIDDEN_DEF_ID,
  IllegalIntentError,
  hashState,
  legalIntents,
  projectState,
  type CardDefinition,
  type CardDefinitionMap,
  type CardInstanceId,
  type GameEvent,
  type GameState,
} from "@/lib/sim/engine";
import { scenario } from "../scripts/harness";

/*
 * #461: `gainControl` names the player who gains control ("Choose a player.
 * They gain control of this and recall it"), instead of always giving the
 * control to the effect's controller. Tested with real intents, the
 * `disempowerSelf`/`exhaustSelf` cost, the recall to the chosen Base, replay
 * determinism and the projection.
 */

const relay: CardDefinition = {
  id: "relay",
  name: "Relay Gear",
  type: "gear",
  domains: ["order"],
  energyCost: 0,
  powerCost: [],
  tags: [],
};

const unit: CardDefinition = {
  id: "unit",
  name: "Test Unit",
  type: "unit",
  domains: ["order"],
  energyCost: 0,
  powerCost: [],
  might: 3,
  tags: [],
};

const handoverScript = {
  name: "Relay Gear",
  abilities: [
    {
      id: "handOver",
      kind: "activated",
      cost: { disempowerSelf: true, exhaustSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choosePlayer", among: "any", bind: "chosen" },
          {
            kind: "gainControl",
            target: "self",
            player: { boundPlayer: { bound: "chosen" } },
          },
          { kind: "recall", target: "self" },
        ],
      },
    },
  ],
  keywords: [{ id: "empower", value: { power: ["A", "A"] } }],
};

const defs: CardDefinitionMap = { relay, unit };

type Game = ReturnType<typeof scenario>;

const relayOf = (game: Game, seat: "p1" | "p2", zone: "base" | "trash") =>
  game.state.players[seat][zone].filter((id) => game.state.cards[id]!.defId === relay.id);

function staged(options: { empowered?: boolean; exhausted?: boolean } = {}): {
  game: Game;
  source: CardInstanceId;
} {
  const game = scenario(
    {
      p1: { base: [relay.id] },
      p2: { base: [unit.id] },
    },
    defs,
    [handoverScript],
  );
  const [source] = relayOf(game, "p1", "base");
  game.edit((draft) => {
    if (options.empowered ?? true) draft.cards[source!]!.empowered = true;
    if (options.exhausted === true) draft.cards[source!]!.exhausted = true;
  });
  return { game, source: source! };
}

function activate(game: Game, source: CardInstanceId): GameEvent[] {
  const intent = legalIntents(game.state, "p1", game.defs).find(
    (candidate) =>
      candidate.type === "activateAbility" &&
      candidate.sourceId === source &&
      candidate.abilityId === "handOver",
  );
  expect(intent).toBeDefined();
  return [...game.apply(intent!).events];
}

function driveChoice(game: Game, chosen: "p1" | "p2"): GameEvent[] {
  const events: GameEvent[] = [];
  for (let guard = 0; guard < 40; guard += 1) {
    const decision = game.state.pendingDecision;
    if (decision !== null) {
      expect(decision).toMatchObject({ kind: "choosePlayer", options: ["p1", "p2"] });
      events.push(...game.decide(chosen).events);
      continue;
    }
    if (game.state.chain.items.length > 0) {
      const needsBoth = game.state.chain.passes.length === 0;
      events.push(...game.apply({ type: "passPriority", seat: game.state.chain.priority! }).events);
      if (needsBoth) {
        events.push(
          ...game.apply({ type: "passPriority", seat: game.state.chain.priority! }).events,
        );
      }
      continue;
    }
    return events;
  }
  throw new Error("The game did not settle");
}

function rejection(run: () => unknown): IllegalIntentError {
  try {
    run();
  } catch (error) {
    if (error instanceof IllegalIntentError) return error;
    throw error;
  }
  throw new Error("The intent was accepted");
}

describe("#461: gainControl names the player who gains control (191)", () => {
  it("gives the chosen player control and recalls the card to their Base", () => {
    const { game, source } = staged();
    const events = [...activate(game, source), ...driveChoice(game, "p2")];

    expect(game.state.cards[source]).toMatchObject({ controller: "p2" });
    expect(game.state.players.p2.base).toContain(source);
    expect(game.state.players.p1.base).not.toContain(source);
    expect(events).toContainEqual({
      kind: "controllerChanged",
      card: source,
      from: "p1",
      to: "p2",
    });
    expect(events).toContainEqual({ kind: "recalled", card: source, seat: "p2" });
    expect(game.state.cards[source]!.exhausted).toBe(true);
    expect(game.state.cards[source]!.empowered).toBeUndefined();
  });

  it("choosing the current controller keeps the card with them and does not move it", () => {
    const { game, source } = staged();
    const events = [...activate(game, source), ...driveChoice(game, "p1")];

    expect(game.state.cards[source]).toMatchObject({ controller: "p1", exhausted: true });
    expect(game.state.players.p1.base).toContain(source);
    expect(game.state.players.p2.base).not.toContain(source);
    expect(events.some((event) => event.kind === "controllerChanged")).toBe(false);
    expect(events.some((event) => event.kind === "recalled")).toBe(false);
  });

  it("pays the disempowerSelf and exhaustSelf cost: it cannot be activated otherwise", () => {
    const notEmpowered = staged({ empowered: false });
    expect(
      legalIntents(notEmpowered.game.state, "p1", notEmpowered.game.defs).some(
        (intent) => intent.type === "activateAbility" && intent.abilityId === "handOver",
      ),
    ).toBe(false);
    expect(
      rejection(() =>
        notEmpowered.game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: notEmpowered.source,
          abilityId: "handOver",
        }),
      ).code,
    ).toBe("cannot_pay_cost");

    const exhausted = staged({ exhausted: true });
    expect(
      legalIntents(exhausted.game.state, "p1", exhausted.game.defs).some(
        (intent) => intent.type === "activateAbility" && intent.abilityId === "handOver",
      ),
    ).toBe(false);
    expect(
      rejection(() =>
        exhausted.game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: exhausted.source,
          abilityId: "handOver",
        }),
      ).code,
    ).toBe("card_exhausted");
  });

  it("replays deterministically and keeps the opponent's hand hidden", () => {
    const run = () => {
      const game = scenario(
        {
          p1: { base: [relay.id], hand: [unit.id] },
          p2: { base: [unit.id], hand: [unit.id] },
        },
        defs,
        [handoverScript],
      );
      const [source] = relayOf(game, "p1", "base");
      game.edit((draft) => {
        draft.cards[source!]!.empowered = true;
      });
      activate(game, source!);
      driveChoice(game, "p2");
      const p2View: GameState = projectState(game.state, "p2");
      for (const handle of p2View.players.p1.hand) {
        expect(p2View.cards[handle]).toMatchObject({ defId: HIDDEN_DEF_ID });
      }
      expect(p2View.cards[source!]).toMatchObject({ controller: "p2" });
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
