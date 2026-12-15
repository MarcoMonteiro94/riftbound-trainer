import { describe, expect, it } from "vitest";
import { activatedAbilitiesOf, DEFAULT_RULES } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  becomeField,
  defsOf,
  drive,
  free,
  makeGame,
  namedIn,
  placeAt,
  rejectionOf,
  resolveAll,
} from "./helpers";

const gardens = free("Gardens of Becoming");
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const defs = defsOf(gardens, sergeant, poro);

function grantedId(game: ReturnType<typeof makeGame>, id: string): string {
  const ability = activatedAbilitiesOf(
    game.state,
    game.defs,
    id as never,
    DEFAULT_RULES.effectProviders,
  ).find((candidate) => candidate.id.startsWith("grant:"));
  if (ability === undefined) throw new Error(`No granted ability on ${id}`);
  return ability.id;
}

describe("Gardens of Becoming: Units here have ':rb_exhaust:: Gain 1 XP.'", () => {
  it("is registered with the granted activated ability", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Gardens of Becoming")).toBe(true);
    expect(CARD_SCRIPTS["Gardens of Becoming"]!.abilities[0]).toMatchObject({
      kind: "passive",
      effects: [
        {
          affects: { type: "unit", location: "here" },
          op: {
            kind: "grantAbility",
            ability: {
              id: "unitGainXp",
              kind: "activated",
              cost: { exhaustSelf: true },
              effect: { kind: "gainXp", amount: 1 },
            },
          },
        },
      ],
    });
  });

  it("exhausts a unit here to gain 1 XP, and rejects it elsewhere or exhausted", () => {
    const game = makeGame({ p1: { base: [sergeant.id, poro.id], runeDeck: [] }, p2: {} }, defs);
    becomeField(game, 0, "Gardens of Becoming", "p1");
    const [here] = namedIn(game, "p1", "base", sergeant.id);
    const [atBase] = namedIn(game, "p1", "base", poro.id);
    placeAt(game, 0, "p1", [here!]);
    const abilityId = grantedId(game, here!);
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: here!,
      abilityId,
    });
    resolveAll(game);
    expect(game.state.cards[here!]!.exhausted).toBe(true);
    expect(game.state.players.p1.xp).toBe(1);
    expect(
      rejectionOf(() =>
        game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: here!,
          abilityId,
        }),
      ).code,
    ).toBe("card_exhausted");
    expect(
      rejectionOf(() =>
        game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: atBase!,
          abilityId: "unitGainXp",
        }),
      ).code,
    ).toBe("unknown_ability");
  });

  it("grants the ability to enemy units here too, for their controller", () => {
    const game = makeGame({ p1: {}, p2: { base: [sergeant.id] } }, defs);
    becomeField(game, 0, "Gardens of Becoming", "p1");
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p1", [enemy!]);
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    game.apply({
      type: "activateAbility",
      seat: "p2",
      sourceId: enemy!,
      abilityId: grantedId(game, enemy!),
    });
    drive(game, {});
    expect(game.state.cards[enemy!]!.exhausted).toBe(true);
    expect(game.state.players.p2.xp).toBe(1);
  });
});
