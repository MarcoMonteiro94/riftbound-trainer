import { describe, expect, it } from "vitest";
import {
  activatedAbilitiesOf,
  DEFAULT_RULES,
  legalIntents,
  type CardInstanceId,
  type IntentInput,
} from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  optionsOf,
  rejectionOf,
  resolveAll,
  type Game,
} from "./helpers";

const forge = def("Forge of the Fluft");
const legend = free("Annie - Dark Child");
const enemyLegend = free("Garen - Might of Demacia");
const axe = free("Long Sword");
const unit = free("Vanguard Sergeant");
const defs = defsOf(forge, legend, enemyLegend, axe, unit);

/** Sets battlefield `index` to `name`, controlled by `controller` (the card's owner stays p1). */
function setField(game: Game, index: 0 | 1, name: string, controller: "p1" | "p2" | null) {
  const card = game.state.battlefields[index]!.card;
  game.edit((draft) => {
    draft.cards[card]!.defId = def(name).id;
    draft.battlefields[index]!.controller = controller;
  });
}

function grantedAbilityId(game: Game, legendId: CardInstanceId): string | undefined {
  const abilities = activatedAbilitiesOf(
    game.state,
    game.defs,
    legendId,
    DEFAULT_RULES.effectProviders,
  );
  return abilities.find((ability) => ability.id.startsWith("grant:"))?.id;
}

describe("Forge of the Fluft: friendly legends have [E]: Attach an Equipment you control to a unit you control.", () => {
  it("is registered with a passive that grants an activated ability to friendly legends", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Forge of the Fluft")).toBe(true);
    expect(CARD_SCRIPTS["Forge of the Fluft"]!.abilities[0]).toMatchObject({
      kind: "passive",
      condition: { kind: "source", filter: { type: "battlefield", controller: "friendly" } },
      effects: [
        {
          affects: { type: "legend", controller: "friendly" },
          op: { kind: "grantAbility", ability: { kind: "activated", cost: { exhaustSelf: true } } },
        },
      ],
    });
  });

  it("lets a friendly legend exhaust to attach a chosen Equipment to a chosen friendly unit", () => {
    const game = makeGame(
      {
        p1: {
          base: [axe.id, axe.id, unit.id, unit.id],
          legend: legend.id,
        },
      },
      defs,
    );
    setField(game, 0, "Forge of the Fluft", "p1");
    const [leg] = namedIn(game, "p1", "legendZone", legend.id);
    const equipment = namedIn(game, "p1", "base", axe.id);
    const units = namedIn(game, "p1", "base", unit.id);
    const abilityId = grantedAbilityId(game, leg!);
    expect(abilityId).toBeDefined();

    const offers = legalIntents(game.state, "p1", game.defs).filter(
      (intent): intent is Extract<IntentInput, { type: "activateAbility" }> =>
        intent.type === "activateAbility" &&
        intent.sourceId === leg &&
        intent.abilityId === abilityId,
    );
    expect(offers).toHaveLength(1);
    game.apply(offers[0]!);

    // First choice: only Equipment you control.
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    expect([...optionsOf(game)].sort()).toEqual([...equipment].sort());
    const before = JSON.stringify(game.state);
    expect(() => game.decide(["not-a-card"])).toThrow();
    expect(JSON.stringify(game.state)).toBe(before);
    game.decide([equipment[0]!]);

    // Second choice: a friendly unit.
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    expect([...optionsOf(game)].sort()).toEqual([...units].sort());
    game.decide([units[0]!]);

    resolveAll(game);
    expect(game.state.cards[leg!]!.exhausted).toBe(true);
    expect(game.state.cards[equipment[0]!]!.attachedTo).toBe(units[0]!);
    expect(game.state.cards[units[0]!]!.attachments).toEqual([equipment[0]!]);
    expect(game.state.cards[units[1]!]!.attachments).toBeUndefined();
  });

  it("works only while you control the battlefield and only on your own legends", () => {
    const game = makeGame(
      {
        p1: { base: [axe.id, unit.id], legend: legend.id },
        p2: { legend: enemyLegend.id },
      },
      defs,
    );
    setField(game, 0, "Forge of the Fluft", "p2");
    const [mine] = namedIn(game, "p1", "legendZone", legend.id);
    const [theirs] = namedIn(game, "p2", "legendZone", enemyLegend.id);
    expect(grantedAbilityId(game, mine!)).toBeUndefined();
    expect(grantedAbilityId(game, theirs!)).toBeDefined();

    setField(game, 0, "Forge of the Fluft", "p1");
    expect(grantedAbilityId(game, mine!)).toBeDefined();
    expect(grantedAbilityId(game, theirs!)).toBeUndefined();

    setField(game, 0, "Forge of the Fluft", null);
    expect(grantedAbilityId(game, mine!)).toBeUndefined();
    expect(grantedAbilityId(game, theirs!)).toBeUndefined();
  });

  it("an exhausted legend cannot activate it", () => {
    const game = makeGame({ p1: { base: [axe.id, unit.id], legend: legend.id } }, defs);
    setField(game, 0, "Forge of the Fluft", "p1");
    const [leg] = namedIn(game, "p1", "legendZone", legend.id);
    const [equipment] = namedIn(game, "p1", "base", axe.id);
    const [ally] = namedIn(game, "p1", "base", unit.id);
    const abilityId = grantedAbilityId(game, leg!)!;
    game.edit((draft) => {
      draft.cards[leg!]!.exhausted = true;
    });
    expect(
      legalIntents(game.state, "p1", game.defs).some(
        (intent) => intent.type === "activateAbility" && intent.abilityId === abilityId,
      ),
    ).toBe(false);
    expect(
      rejectionOf(() =>
        game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: leg!,
          abilityId,
        }),
      ).code,
    ).toBe("card_exhausted");
    expect(game.state.cards[equipment!]!.attachedTo).toBeUndefined();
    expect(game.state.cards[ally!]!.attachments).toBeUndefined();
  });
});
