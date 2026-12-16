import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import {
  DEFAULT_RULES,
  getMight,
  hashState,
  hasKeyword,
  keywordValue,
  type CardInstanceId,
} from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { cardScriptSchema, effectOpSchema } from "@/lib/sim/scripts/schema";
import {
  defsOf,
  driveWith,
  free,
  makeGame,
  namedIn,
  resolveAll,
  type Game,
} from "./lot-336/helpers";

const refuge = free("Spirit's Refuge");
const poro = free("Daring Poro");
const sergeant = free("Vanguard Sergeant");
const pouty = free("Pouty Poro");
const monument = free("Petricite Monument");
const gust = free("Gust");
const defs = defsOf(refuge, poro, sergeant, pouty, monument, gust);
const providers = DEFAULT_RULES.effectProviders;

const deflect = (game: Game, id: CardInstanceId) =>
  keywordValue(game.state, game.defs, id, "deflect", providers);

const hasDeflect = (game: Game, id: CardInstanceId) =>
  hasKeyword(game.state, game.defs, id, "deflect", providers);

describe("Spirit's Refuge: When you play this, buff a friendly unit. Friendly buffed units have [Deflect] if they didn't already.", () => {
  it("is registered and Trainer-ready, with the buff trigger and the conditional Deflect passive", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Spirit's Refuge")).toBe(true);
    expect(hasRulesScript("Spirit's Refuge")).toBe(true);
    expect(cardRulesSupport(findCatalogCard("Spirit's Refuge")!)).toBe(true);
    expect(CARD_SCRIPTS["Spirit's Refuge"]!.abilities).toMatchObject([
      {
        kind: "triggered",
        trigger: { event: "cardPlayed", filter: { self: true } },
        effect: {
          kind: "sequence",
          steps: [
            {
              kind: "choose",
              filter: { type: "unit", controller: "friendly" },
              bind: "unit",
            },
            { kind: "buff", target: { bound: "unit" } },
          ],
        },
      },
      {
        kind: "passive",
        effects: [
          {
            affects: { type: "unit", controller: "friendly", buffed: true },
            op: {
              kind: "grantKeyword",
              keyword: { id: "deflect" },
              onlyIfMissing: true,
            },
          },
        ],
      },
    ]);
  });

  it("accepts onlyIfMissing in the effect op schema and rejects it on non-grant ops", () => {
    expect(
      effectOpSchema.safeParse({
        kind: "grantKeyword",
        keyword: { id: "deflect" },
        onlyIfMissing: true,
      }).success,
    ).toBe(true);
    expect(
      effectOpSchema.safeParse({
        kind: "removeKeyword",
        keyword: "deflect",
        onlyIfMissing: true,
      }).success,
    ).toBe(false);
    expect(
      cardScriptSchema.safeParse({
        name: "Probe",
        abilities: [
          {
            id: "grant",
            kind: "passive",
            effects: [
              {
                affects: { type: "unit" },
                op: {
                  kind: "grantKeyword",
                  keyword: { id: "deflect" },
                  onlyIfMissing: true,
                },
                duration: "whileSourceOnBoard",
              },
            ],
          },
        ],
      }).success,
    ).toBe(true);
  });

  it("buffs the chosen friendly unit when played and gives it [Deflect]", () => {
    const game = makeGame(
      {
        p1: { hand: [refuge.id], base: [poro.id, sergeant.id] },
        p2: { mainDeck: Array<string>(4).fill(gust.id) },
      },
      defs,
    );
    const [buffTarget] = namedIn(game, "p1", "base", poro.id);
    const [other] = namedIn(game, "p1", "base", sergeant.id);
    game.play(refuge.id);
    driveWith(game, (decision) => {
      if (decision.kind !== "chooseObjects") throw new Error(`Unexpected ${decision.kind}`);
      expect(decision.options).toContain(buffTarget);
      return [buffTarget!];
    });
    resolveAll(game);
    expect(game.state.cards[buffTarget!]!.counters).toEqual({ buff: 1 });
    expect(getMight(game.state, game.defs, buffTarget!, providers)).toBe(3);
    expect(deflect(game, buffTarget!)).toBe(1);
    expect(game.state.cards[other!]!.counters).toBeUndefined();
    expect(hasDeflect(game, other!)).toBe(false);
    expect(namedIn(game, "p1", "base", refuge.id)).toHaveLength(1);
  });

  it("enters without asking for a buff target when there is no friendly unit", () => {
    const game = makeGame({ p1: { hand: [refuge.id] } }, defs);
    game.play(refuge.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "base", refuge.id)).toHaveLength(1);
    expect(game.state.pendingDecision).toBeNull();
  });

  it("does not stack [Deflect] on a buffed unit with two copies of Spirit's Refuge", () => {
    const game = makeGame(
      { p1: { base: [refuge.id, refuge.id, poro.id, sergeant.id] }, p2: { base: [poro.id] } },
      defs,
    );
    const [buffed] = namedIn(game, "p1", "base", poro.id);
    const [unbuffed] = namedIn(game, "p1", "base", sergeant.id);
    const [enemy] = namedIn(game, "p2", "base", poro.id);
    game.edit((draft) => {
      draft.cards[buffed!]!.counters = { buff: 1 };
      draft.cards[enemy!]!.counters = { buff: 1 };
    });
    expect(deflect(game, buffed!)).toBe(1);
    expect(hasDeflect(game, unbuffed!)).toBe(false);
    expect(hasDeflect(game, enemy!)).toBe(false);
  });

  it("does not stack [Deflect] on a buffed unit that already has it printed or from another passive", () => {
    const printed = makeGame({ p1: { base: [refuge.id, refuge.id, pouty.id] } }, defs);
    const [already] = namedIn(printed, "p1", "base", pouty.id);
    printed.edit((draft) => {
      draft.cards[already!]!.counters = { buff: 1 };
    });
    expect(deflect(printed, already!)).toBe(1);

    const passive = makeGame(
      { p1: { base: [refuge.id, refuge.id, monument.id, poro.id, sergeant.id] } },
      defs,
    );
    const [buffed] = namedIn(passive, "p1", "base", poro.id);
    const [unbuffed] = namedIn(passive, "p1", "base", sergeant.id);
    passive.edit((draft) => {
      draft.cards[buffed!]!.counters = { buff: 1 };
    });
    expect(deflect(passive, buffed!)).toBe(1);
    expect(deflect(passive, unbuffed!)).toBe(1);
  });

  it("grants Deflect only while the source stays on the board", () => {
    const game = makeGame({ p1: { base: [refuge.id, poro.id] } }, defs);
    const [buffed] = namedIn(game, "p1", "base", poro.id);
    const [source] = namedIn(game, "p1", "base", refuge.id);
    game.edit((draft) => {
      draft.cards[buffed!]!.counters = { buff: 1 };
    });
    expect(deflect(game, buffed!)).toBe(1);
    game.edit((draft) => {
      draft.players.p1.base = draft.players.p1.base.filter((id) => id !== source);
      draft.players.p1.trash.push(source!);
    });
    expect(hasDeflect(game, buffed!)).toBe(false);
  });

  it("replays deterministically", () => {
    const run = () => {
      const game = makeGame(
        {
          p1: { hand: [refuge.id], base: [poro.id, sergeant.id] },
          p2: { mainDeck: Array<string>(4).fill(gust.id) },
        },
        defs,
      );
      const [target] = namedIn(game, "p1", "base", poro.id);
      game.play(refuge.id);
      driveWith(game, (decision) => {
        if (decision.kind !== "chooseObjects") throw new Error(`Unexpected ${decision.kind}`);
        return [target!];
      });
      resolveAll(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
