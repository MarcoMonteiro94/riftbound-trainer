import { describe, expect, it } from "vitest";
import { moveCard } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll, type Game } from "./helpers";

const legion = free("Undying Legion");
const other = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(legion, other, gust);

function setup(playedAnother: boolean, energy = 3, fury = 1) {
  const game = makeGame({ p1: { base: [other.id, legion.id], hand: [gust.id] } }, defs);
  const [legionId] = namedIn(game, "p1", "base", legion.id);
  const [otherId] = namedIn(game, "p1", "base", other.id);
  let moved = legionId!;
  game.edit((draft) => {
    moved = moveCard(draft, legionId!, { zone: "trash", seat: "p1" });
    draft.runePools.p1.energy = energy;
    draft.runePools.p1.power.fury = fury;
    if (playedAnother) draft.finalizedThisTurn.p1 = [otherId!];
  });
  return { game, legionId: moved };
}

function playFromTrash(game: Game, legionId: string) {
  game.apply({ type: "playCard", seat: "p1", cardId: legionId as never });
  resolveAll(game);
}

describe("Undying Legion: [Legion][>] You may play me from your trash for :rb_energy_3::rb_rune_fury:.", () => {
  it("is registered with the Legion dependent permission and replacement cost", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Undying Legion")).toBe(true);
    const ability = CARD_SCRIPTS["Undying Legion"]!.keywords![0]!.ability!;
    expect(CARD_SCRIPTS["Undying Legion"]!.keywords![0]!.id).toBe("legion");
    expect(ability).toMatchObject({
      kind: "passive",
      effects: [
        { affects: "self", op: { kind: "permission", fromZone: "trash", types: ["unit"] } },
        {
          affects: "self",
          op: { kind: "modifyCost", replaceBase: { energy: 3, power: ["fury"] } },
        },
      ],
    });
  });

  it("can be played from the trash for [3][fury] when another card was played this turn", () => {
    const { game, legionId } = setup(true);
    playFromTrash(game, legionId);
    expect(namedIn(game, "p1", "base", legion.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", legion.id)).toHaveLength(0);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.power.fury).toBe(0);
  });

  it("cannot be played from the trash without Legion or without the cost", () => {
    const noLegion = setup(false);
    expect(() => playFromTrash(noLegion.game, noLegion.legionId)).toThrow();
    expect(namedIn(noLegion.game, "p1", "trash", legion.id)).toHaveLength(1);

    const noFury = setup(true, 3, 0);
    expect(() => playFromTrash(noFury.game, noFury.legionId)).toThrow();
    expect(namedIn(noFury.game, "p1", "trash", legion.id)).toHaveLength(1);

    const poor = setup(true, 2, 1);
    expect(() => playFromTrash(poor.game, poor.legionId)).toThrow();
  });
});
