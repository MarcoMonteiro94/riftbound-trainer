import { describe, expect, it } from "vitest";
import { findCatalogCard } from "@/lib/sim/cards/catalog";
import { CARD_OVERRIDES, toCardDefinition } from "@/lib/sim/cards/to-card-definition";
import { DEFAULT_RULES, hashState, keywordsOf, moveCard } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { MASTER_YI_HONED } from "@/lib/sim/scripts/cards/master-yi-honed";
import { baseOf, bodyRune, def, defsOf, exhaust, makeGame, recycle } from "./helpers";

const honed = def("Master Yi - Honed");
const sergeant = { ...def("Vanguard Sergeant"), energyCost: 0, powerCost: [] };
const defs = defsOf(honed, sergeant, bodyRune);
const providers = DEFAULT_RULES.effectProviders;

function playHoned() {
  const game = makeGame(
    { p1: { hand: [honed.id], runes: Array<string>(8).fill(bodyRune.id) } },
    defs,
  );
  const runes = baseOf(game, "p1");
  game.play(honed.id, {
    payWith: [...runes.slice(0, 7).map(exhaust), recycle(runes[7]!)],
  });
  game.passBoth();
  const played = baseOf(game, "p1").find((id) => game.state.cards[id]!.defId === honed.id)!;
  return { game, played };
}

describe("Master Yi - Honed: [Ganking]. I enter ready.", () => {
  it("is registered and carries Ganking and the ready entrance", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Master Yi - Honed")).toBe(true);
    expect(
      toCardDefinition(findCatalogCard("Master Yi - Honed")!, CARD_OVERRIDES).abilities,
    ).toHaveLength(1);
    expect(MASTER_YI_HONED.keywords).toEqual([{ id: "ganking" }]);
  });

  it("is played for its cost into the Base ready, not exhausted", () => {
    const { game, played } = playHoned();
    expect(game.state.cards[played]).toMatchObject({ exhausted: false, defId: honed.id });
    expect(keywordsOf(game.state, game.defs, played, providers)).toEqual([{ id: "ganking" }]);
  });

  it("its Ganking lets it Standard Move from one battlefield to another", () => {
    const { game, played } = playHoned();
    const second = game.state.battlefields[1]!.card;
    game.edit((draft) => {
      moveCard(draft, played, { zone: "battlefield", battlefield: 0, slot: "units" });
      draft.cards[played]!.exhausted = false;
    });
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [played],
      destination: { kind: "battlefield", id: second },
    });
    expect(game.state.battlefields[1]!.units).toContain(played);
  });

  it("replays to the same state", () => {
    const run = () => hashState(playHoned().game.state);
    expect(run()).toBe(run());
  });
});
