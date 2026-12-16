import { describe, expect, it } from "vitest";
import {
  HIDDEN_DEF_ID,
  hashState,
  legalIntents,
  projectState,
  type CardInstanceId,
} from "@/lib/sim/engine";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, field, free, makeGame, namedIn, placeAt, rejectionOf, type Game } from "./helpers";

const glowstone = free("Glowstone");
const poro = free("Daring Poro");
const gust = free("Gust");
const defs = defsOf(glowstone, poro, gust);

function driveChoice(game: Game, chosen: "p1" | "p2") {
  for (let guard = 0; guard < 60; guard += 1) {
    const decision = game.state.pendingDecision;
    if (decision !== null) {
      expect(decision).toMatchObject({ kind: "choosePlayer", options: ["p1", "p2"] });
      game.decide(chosen);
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

function empower(game: Game, source: CardInstanceId) {
  const intent = legalIntents(game.state, "p1", game.defs).find(
    (candidate) =>
      candidate.type === "activateAbility" &&
      candidate.sourceId === source &&
      candidate.abilityId === "kw:empower:0",
  );
  expect(intent).toBeDefined();
  return game.apply(intent!);
}

function activateHandOver(game: Game, source: CardInstanceId) {
  const intent = legalIntents(game.state, "p1", game.defs).find(
    (candidate) =>
      candidate.type === "activateAbility" &&
      candidate.sourceId === source &&
      candidate.abilityId === "handOver",
  );
  expect(intent).toBeDefined();
  return game.apply(intent!);
}

function staged(options: { atBattlefield?: boolean; enemyUnit?: boolean } = {}) {
  const game = makeGame(
    {
      p1: { base: [glowstone.id, poro.id], mainDeck: Array<string>(5).fill(gust.id) },
      p2: {
        base: options.enemyUnit === false ? [] : [poro.id],
        mainDeck: Array<string>(5).fill(gust.id),
      },
    },
    defs,
  );
  const [source] = namedIn(game, "p1", "base", glowstone.id);
  if (options.atBattlefield === true) placeAt(game, 0, "p1", [source!]);
  game.edit((draft) => {
    draft.runePools.p1.universal = 2;
  });
  return { game, source: source! };
}

describe("Glowstone: Empower [A][A]; Disempower this, [E]: choose a player, they gain control and recall it; end of your turn, kill this and deal 5 to all units you control", () => {
  it("is registered and marks the card Trainer-ready", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Glowstone")).toBe(true);
    expect(CARD_SCRIPTS["Glowstone"]).toMatchObject({
      keywords: [{ id: "empower", value: { power: ["A", "A"] } }],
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
        {
          id: "endOfTurnKillAndDeal",
          kind: "triggered",
          trigger: { event: "stepStarted", step: "ending", player: "you" },
          effect: {
            kind: "sequence",
            steps: [
              { kind: "kill", target: "self" },
              { kind: "deal", target: { type: "unit", controller: "friendly" }, amount: 5 },
            ],
          },
        },
      ],
    });
    expect(hasRulesScript("Glowstone")).toBe(true);
    expect(cardRulesSupport(findCatalogCard("Glowstone")!)).toBe(true);
  });

  it("Empowers for 2 Power of any domain and not with Energy alone or twice", () => {
    const { game, source } = staged();
    game.edit((draft) => {
      draft.runePools.p1.universal = 0;
      draft.runePools.p1.energy = 2;
    });
    expect(
      legalIntents(game.state, "p1", game.defs).some(
        (intent) =>
          intent.type === "activateAbility" &&
          intent.sourceId === source &&
          intent.abilityId === "kw:empower:0",
      ),
    ).toBe(false);
    expect(
      rejectionOf(() =>
        game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: source,
          abilityId: "kw:empower:0",
        }),
      ).code,
    ).toBe("cannot_pay_cost");

    game.edit((draft) => {
      draft.runePools.p1.energy = 0;
      draft.runePools.p1.universal = 2;
    });
    empower(game, source);
    driveChoice(game, "p1");
    expect(game.state.cards[source]!.empowered).toBe(true);
    expect(game.state.runePools.p1.universal).toBe(0);
    expect(
      rejectionOf(() =>
        game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: source,
          abilityId: "kw:empower:0",
        }),
      ).code,
    ).toBe("condition_not_met");
  });

  it("Disempowers and exhausts to hand control to the chosen player, recalling it to their Base", () => {
    const { game, source } = staged({ atBattlefield: true });
    empower(game, source);
    driveChoice(game, "p1");
    activateHandOver(game, source);
    driveChoice(game, "p2");

    expect(game.state.cards[source]).toMatchObject({ controller: "p2", exhausted: true });
    expect(game.state.cards[source]!.empowered).toBeUndefined();
    expect(game.state.players.p2.base).toContain(source);
    expect(game.state.players.p1.base).not.toContain(source);
    expect(field(game, 0).gear).not.toContain(source);
  });

  it("can hand control back to its controller and recalls it to their own Base", () => {
    const { game, source } = staged({ atBattlefield: true });
    empower(game, source);
    driveChoice(game, "p1");
    activateHandOver(game, source);
    driveChoice(game, "p1");

    expect(game.state.cards[source]).toMatchObject({ controller: "p1", exhausted: true });
    expect(game.state.players.p1.base).toContain(source);
    expect(game.state.cards[source]!.empowered).toBeUndefined();
  });

  it("cannot use the handover ability while not Empowered or while exhausted", () => {
    const { game, source } = staged({ atBattlefield: true });
    // Not Empowered yet.
    expect(
      legalIntents(game.state, "p1", game.defs).some(
        (intent) =>
          intent.type === "activateAbility" &&
          intent.sourceId === source &&
          intent.abilityId === "handOver",
      ),
    ).toBe(false);
    expect(
      rejectionOf(() =>
        game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: source,
          abilityId: "handOver",
        }),
      ).code,
    ).toBe("cannot_pay_cost");

    game.edit((draft) => {
      draft.cards[source]!.empowered = true;
      draft.cards[source]!.exhausted = true;
    });
    expect(
      legalIntents(game.state, "p1", game.defs).some(
        (intent) =>
          intent.type === "activateAbility" &&
          intent.sourceId === source &&
          intent.abilityId === "handOver",
      ),
    ).toBe(false);
    expect(
      rejectionOf(() =>
        game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: source,
          abilityId: "handOver",
        }),
      ).code,
    ).toBe("card_exhausted");
  });

  it("at the end of its controller's turn kills itself and deals 5 to all units they control", () => {
    const { game, source } = staged({ atBattlefield: true });
    const ownPoro = namedIn(game, "p1", "base", poro.id)[0]!;
    const enemyPoro = namedIn(game, "p2", "base", poro.id)[0]!;
    game.edit((draft) => {
      // The controller's Base unit and the enemy Base unit, both at 2 Might.
      draft.battlefields[0]!.units.push(ownPoro);
      draft.players.p1.base = draft.players.p1.base.filter((id) => id !== ownPoro);
    });
    game.apply({ type: "endTurn", seat: "p1" });
    // The ending trigger is mandatory: no yes/no decision.
    expect(game.state.pendingDecision).toBeNull();
    while (game.state.chain.items.length > 0) game.passBoth();
    expect(game.state.pendingDecision).toBeNull();

    expect(game.state.cards[source]).toBeUndefined();
    expect(game.state.players.p1.trash.map((id) => game.state.cards[id]?.defId)).toContain(
      "glowstone",
    );
    expect(game.state.cards[ownPoro]).toBeUndefined();
    expect(namedIn(game, "p1", "trash", poro.id)).toHaveLength(1);
    expect(game.state.cards[enemyPoro]).toMatchObject({ damage: 0 });
    expect(game.state.players.p2.base).toContain(enemyPoro);
  });

  it("triggers at the end of the chosen player's turn after the handover, damaging only their units", () => {
    const { game, source } = staged();
    const ownPoro = namedIn(game, "p1", "base", poro.id)[0]!;
    const enemyPoro = namedIn(game, "p2", "base", poro.id)[0]!;
    empower(game, source);
    driveChoice(game, "p1");
    activateHandOver(game, source);
    driveChoice(game, "p2");

    game.apply({ type: "endTurn", seat: "p1" });
    while (game.state.chain.items.length > 0) game.passBoth();
    // p1's end of turn does not trigger the gear controlled by p2.
    expect(game.state.cards[source]).toMatchObject({ controller: "p2" });
    expect(game.state.players.p2.base).toContain(source);
    expect(game.state.cards[ownPoro]).toMatchObject({ damage: 0 });

    game.apply({ type: "endTurn", seat: "p2" });
    while (game.state.chain.items.length > 0) game.passBoth();
    expect(game.state.cards[source]).toBeUndefined();
    expect(game.state.players.p1.trash.map((id) => game.state.cards[id]?.defId)).toContain(
      "glowstone",
    );
    expect(game.state.cards[enemyPoro]).toBeUndefined();
    expect(namedIn(game, "p2", "trash", poro.id)).toHaveLength(1);
    expect(game.state.cards[ownPoro]).toMatchObject({ damage: 0 });
    expect(game.state.players.p1.base).toContain(ownPoro);
  });

  it("replays deterministically and keeps hidden hands hidden", () => {
    const run = () => {
      const game = makeGame(
        {
          p1: {
            base: [glowstone.id, poro.id],
            hand: [gust.id],
            mainDeck: Array<string>(5).fill(poro.id),
          },
          p2: {
            base: [poro.id],
            hand: [gust.id],
            mainDeck: Array<string>(5).fill(poro.id),
          },
        },
        defs,
      );
      const [source] = namedIn(game, "p1", "base", glowstone.id);
      game.edit((draft) => {
        draft.runePools.p1.universal = 2;
      });
      empower(game, source!);
      driveChoice(game, "p1");
      activateHandOver(game, source!);
      driveChoice(game, "p2");
      game.apply({ type: "endTurn", seat: "p1" });
      while (game.state.chain.items.length > 0) game.passBoth();
      game.apply({ type: "endTurn", seat: "p2" });
      while (game.state.chain.items.length > 0) game.passBoth();
      const p1View = projectState(game.state, "p1");
      for (const handle of p1View.players.p2.hand) {
        expect(p1View.cards[handle]).toMatchObject({ defId: HIDDEN_DEF_ID });
      }
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
