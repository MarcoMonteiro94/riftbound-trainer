import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, hasKeyword, keywordValue } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  answer,
  def,
  defsOf,
  driveWith,
  free,
  makeGame,
  namedIn,
  resolveAll,
  setPool,
  toTrash,
  type Game,
} from "./helpers";

const monk = def("Gust Monk");
const poro = free("Daring Poro");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(monk, poro, sergeant);
const providers = DEFAULT_RULES.effectProviders;

function playMonk(options: { pay: boolean | null; trash?: boolean; enemy?: boolean }): Game {
  const game = makeGame(
    {
      p1: { hand: [monk.id], base: [poro.id] },
      p2: { base: options.enemy === false ? [] : [sergeant.id, poro.id] },
    },
    defs,
  );
  const [trashCard] = namedIn(game, "p2", "base", poro.id);
  if (options.trash !== false) toTrash(game, trashCard!, "p2");
  setPool(game, options.pay === null ? 2 : 3);
  game.play(monk.id);
  if (options.pay !== null) {
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    answer(game, options.pay);
  } else {
    expect(game.state.pendingDecision).toBeNull();
  }
  if (options.pay === true && options.trash !== false && options.enemy !== false) {
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    driveWith(game, (decision) => {
      if (decision.kind !== "chooseObjects") return true;
      return decision.options.includes(enemy!) ? [enemy!] : [decision.options[0]!];
    });
  } else {
    resolveAll(game);
  }
  return game;
}

describe("Gust Monk: pay [1] as an additional cost; if paid, banish a card from any trash to give a unit [Assault 2] this turn.", () => {
  it("is registered with the optional 1 Energy cost and the paid banish/Assault trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Gust Monk")).toBe(true);
    expect(CARD_SCRIPTS["Gust Monk"]!.additionalCosts).toMatchObject([
      { id: "energy", optional: true, cost: { energy: 1 } },
    ]);
    expect(CARD_SCRIPTS["Gust Monk"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
    });
  });

  it("banishes a card from any trash and gives a chosen unit Assault 2 this turn", () => {
    const game = playMonk({ pay: true });
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    expect(namedIn(game, "p2", "trash", poro.id)).toHaveLength(0);
    expect(namedIn(game, "p2", "banishment", poro.id)).toHaveLength(1);
    expect(hasKeyword(game.state, game.defs, enemy!, "assault", providers)).toBe(true);
    expect(keywordValue(game.state, game.defs, enemy!, "assault", providers)).toBe(2);
    expect(game.state.runePools.p1.energy).toBe(0);
  });

  it("declining keeps the trash card and gives no Assault", () => {
    const game = playMonk({ pay: false });
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    const [unit] = namedIn(game, "p1", "base", monk.id);
    expect(namedIn(game, "p2", "trash", poro.id)).toHaveLength(1);
    expect(game.state.runePools.p1.energy).toBe(1);
    expect(hasKeyword(game.state, game.defs, enemy!, "assault", providers)).toBe(false);
    expect(hasKeyword(game.state, game.defs, unit!, "assault", providers)).toBe(false);
  });

  it("does not offer the extra Energy when it cannot be paid", () => {
    const game = playMonk({ pay: null });
    const [unit] = namedIn(game, "p1", "base", monk.id);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(hasKeyword(game.state, game.defs, unit!, "assault", providers)).toBe(false);
    expect(namedIn(game, "p2", "trash", poro.id)).toHaveLength(1);
  });

  it("cannot banish or give Assault when every trash is empty", () => {
    const game = playMonk({ pay: true, trash: false });
    const [unit] = namedIn(game, "p1", "base", monk.id);
    expect(namedIn(game, "p1", "base", monk.id)).toHaveLength(1);
    expect(hasKeyword(game.state, game.defs, unit!, "assault", providers)).toBe(false);
    expect(game.state.runePools.p1.energy).toBe(0);
  });
});
