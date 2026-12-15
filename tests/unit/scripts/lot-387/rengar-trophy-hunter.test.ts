import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, hasKeyword, legalIntents } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  field,
  free,
  makeGame,
  namedIn,
  rejectionOf,
  resolveAll,
  type Game,
} from "./helpers";

const rengar = free("Rengar - Trophy Hunter");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(rengar, sergeant);
const providers = DEFAULT_RULES.effectProviders;

function enemyAtField(game: Game, index: 0 | 1, enemy: string, controller: "p1" | "p2" | null) {
  game.edit((draft) => {
    const card = draft.battlefields[index]!;
    draft.players.p2.base = draft.players.p2.base.filter((id) => id !== enemy);
    card.units.push(enemy as never);
    card.controller = controller;
    if (controller !== null) draft.cards[card.card]!.controller = controller;
  });
}

describe("Rengar - Trophy Hunter", () => {
  it("is registered with [Ambush] and the enemy-units permission", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Rengar - Trophy Hunter")).toBe(true);
    expect(CARD_SCRIPTS["Rengar - Trophy Hunter"]!.keywords).toEqual([{ id: "ambush" }]);
    const game = makeGame({ p1: { hand: [rengar.id] } }, defs);
    const [card] = namedIn(game, "p1", "hand", rengar.id);
    expect(hasKeyword(game.state, game.defs, card!, "ambush", providers)).toBe(true);
  });

  it("may be played to an uncontrolled battlefield that has enemy units and no friendly units", () => {
    const game = makeGame({ p1: { hand: [rengar.id] }, p2: { base: [sergeant.id] } }, defs);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    enemyAtField(game, 0, enemy!, null);
    const location = { kind: "battlefield" as const, id: field(game, 0).card };
    expect(
      legalIntents(game.state, "p1", game.defs).some(
        (intent) =>
          intent.type === "playCard" &&
          intent.cardId === namedIn(game, "p1", "hand", rengar.id)[0] &&
          intent.location?.kind === "battlefield" &&
          intent.location.id === location.id,
      ),
    ).toBe(true);
    game.play(rengar.id, { location });
    resolveAll(game);
    expect(field(game, 0).units.some((id) => game.state.cards[id]!.defId === rengar.id)).toBe(true);
  });

  it("may also be played to a battlefield you control that has enemy units", () => {
    const game = makeGame({ p1: { hand: [rengar.id] }, p2: { base: [sergeant.id] } }, defs);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    enemyAtField(game, 0, enemy!, "p1");
    game.play(rengar.id, { location: { kind: "battlefield", id: field(game, 0).card } });
    resolveAll(game);
    expect(field(game, 0).units.some((id) => game.state.cards[id]!.defId === rengar.id)).toBe(true);
  });

  it("rejects an empty battlefield with no enemy units", () => {
    const game = makeGame({ p1: { hand: [rengar.id] }, p2: { base: [sergeant.id] } }, defs);
    expect(
      rejectionOf(() =>
        game.play(rengar.id, { location: { kind: "battlefield", id: field(game, 1).card } }),
      ).code,
    ).toBe("invalid_location");
  });
});
