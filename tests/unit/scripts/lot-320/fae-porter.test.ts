import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  answer,
  chaosRune,
  defsOf,
  free,
  makeGame,
  namedIn,
  resolveAll,
  settle,
  type Game,
} from "../lot-317/helpers";

const card = free("Fae Porter");
const ally = free("Vanguard Sergeant");
const defs = defsOf(card, ally, chaosRune);

function stage(chaos = 1) {
  const game = makeGame(
    {
      p1: { base: [card.id, ally.id] },
      p2: { base: [ally.id] },
    },
    defs,
  );
  if (chaos > 0) {
    game.edit((draft) => {
      draft.runePools.p1.power.chaos = chaos;
    });
  }
  const [porter] = namedIn(game, "p1", "base", card.id);
  const [helper] = namedIn(game, "p1", "base", ally.id);
  const field = game.state.battlefields[0]!.card;
  game.apply({
    type: "standardMove",
    seat: "p1",
    unitIds: [porter!],
    destination: { kind: "battlefield", id: field },
  });
  settle(game);
  return { game, porter: porter!, helper: helper!, field };
}

function optionsOf(game: Game): readonly string[] {
  const decision = game.state.pendingDecision!;
  expect(decision).toMatchObject({ kind: "chooseObjects" });
  return decision.options as readonly string[];
}

describe("Fae Porter: When I move to a battlefield, you may pay [chaos] to move a unit you control to the same battlefield.", () => {
  it("is registered with the optional move trigger and the Chaos cost", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Fae Porter")).toBe(true);
    expect(CARD_SCRIPTS["Fae Porter"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "unitMoved", filter: { self: true, location: "battlefield" } },
      optional: true,
      cost: { power: ["chaos"] },
    });
  });

  it("paid, moves another friendly unit you choose to the same battlefield", () => {
    const { game, helper, field } = stage();
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    answer(game, true);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect(optionsOf(game)).not.toContain(namedIn(game, "p2", "base", ally.id)[0]);
    expect(optionsOf(game)).toContain(helper);
    game.decide([helper]);
    resolveAll(game);
    expect(game.state.battlefields[0]!.card).toBe(field);
    expect(game.state.battlefields[0]!.units).toContain(helper);
    expect(game.state.players.p1.base).not.toContain(helper);
    expect(game.state.runePools.p1.power.chaos).toBe(0);
  });

  it("declined, the other unit stays and Chaos is not spent", () => {
    const { game, helper } = stage();
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    answer(game, false);
    resolveAll(game);
    expect(game.state.players.p1.base).toContain(helper);
    expect(game.state.runePools.p1.power.chaos).toBe(1);
  });

  it("without Chaos, only declining is offered and the other unit stays", () => {
    const { game, helper } = stage(0);
    expect(game.state.pendingDecision).toMatchObject({
      kind: "yesNo",
      seat: "p1",
      options: [false],
    });
    game.decide(false);
    resolveAll(game);
    expect(game.state.players.p1.base).toContain(helper);
  });

  it("does not trigger when another friendly unit moves to a battlefield", () => {
    const game = makeGame({ p1: { base: [card.id, ally.id] } }, defs);
    const [helper] = namedIn(game, "p1", "base", ally.id);
    const field = game.state.battlefields[0]!.card;
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [helper!],
      destination: { kind: "battlefield", id: field },
    });
    settle(game);
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    expect(game.state.battlefields[0]!.units).toContain(helper);
  });
});
