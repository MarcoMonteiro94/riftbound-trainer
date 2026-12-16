import { describe, expect, it } from "vitest";
import type { CardInstanceId } from "@/lib/sim/engine";
import { def, defsOf, driveWith, free, makeGame, namedIn } from "./helpers";

const pickpocket = free("Pickpocket");
const cheap = def("Cull");
const pricier = def("Brutalizer");
const defs = defsOf(pickpocket, cheap, pricier);

function playPickpocket(
  setup: Parameters<typeof makeGame>[0],
  accept: boolean,
  pick?: (options: readonly CardInstanceId[]) => CardInstanceId,
) {
  const game = makeGame(setup, defs);
  const asked = { options: [] as (readonly CardInstanceId[])[], may: false };
  game.play(pickpocket.id);
  driveWith(game, (decision) => {
    if (decision.kind === "chooseObjects") {
      const options = decision.options as readonly CardInstanceId[];
      asked.options.push(options);
      return [pick?.(options) ?? options[0]!];
    }
    if (decision.kind === "yesNo") {
      asked.may = true;
      return accept;
    }
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
  return { game, asked };
}

describe("Pickpocket: when played, may kill a gear costing 1 or less to play a Gold token exhausted", () => {
  it("kills a cheap gear (either controller) and plays an exhausted Gold token", () => {
    const { game, asked } = playPickpocket(
      { p1: { hand: [pickpocket.id] }, p2: { base: [cheap.id, pricier.id] } },
      true,
    );
    expect(asked.may).toBe(true);
    expect(namedIn(game, "p2", "trash", cheap.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "base", pricier.id)).toHaveLength(1);
    const [gold] = namedIn(game, "p1", "base", "token:Gold");
    expect(gold).toBeDefined();
    expect(game.state.cards[gold!]).toMatchObject({ exhausted: true, token: true });
  });

  it("declining leaves the gear and plays no Gold token", () => {
    const { game, asked } = playPickpocket(
      { p1: { hand: [pickpocket.id], base: [cheap.id] } },
      false,
    );
    expect(asked.may).toBe(true);
    expect(namedIn(game, "p1", "base", cheap.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", "token:Gold")).toHaveLength(0);
  });

  it("does not ask when only gears cost more than 1 are around", () => {
    const { game, asked } = playPickpocket(
      { p1: { hand: [pickpocket.id], base: [pricier.id] }, p2: { base: [pricier.id] } },
      true,
    );
    expect(asked.may).toBe(false);
    expect(namedIn(game, "p1", "base", "token:Gold")).toHaveLength(0);
    expect(namedIn(game, "p1", "base", pricier.id)).toHaveLength(1);
  });
});
