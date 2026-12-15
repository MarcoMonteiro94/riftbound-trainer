import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, keywordsOf, tokenDefinitionId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, drive, free, makeGame, namedIn, placeAt, type Game } from "./helpers";

const pyke = free("Pyke - Returned");
const poro = free("Daring Poro");
const sergeant = free("Vanguard Sergeant");
const vengeance = free("Vengeance");
const defs = defsOf(pyke, poro, sergeant, vengeance);
const goldId = tokenDefinitionId("Gold");
const providers = DEFAULT_RULES.effectProviders;

function killWith(game: Game, target: string) {
  game.play(vengeance.id);
  drive(game, (decision) => {
    if (decision.kind === "chooseObjects") return [target];
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
}

describe("Pyke - Returned: [Hidden]. [Backline]. Once each turn, when an enemy unit dies while I'm at a battlefield, play a Gold gear token exhausted.", () => {
  it("is registered with Hidden, Backline and the limited death trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Pyke - Returned")).toBe(true);
    expect(CARD_SCRIPTS["Pyke - Returned"]!.keywords).toEqual([
      { id: "hidden" },
      { id: "backline" },
    ]);
    expect(CARD_SCRIPTS["Pyke - Returned"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      limit: { per: "turn", times: 1 },
    });
    const game = makeGame({ p1: { base: [pyke.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", pyke.id);
    expect(keywordsOf(game.state, game.defs, unit!, providers).map(({ id }) => id)).toEqual(
      expect.arrayContaining(["hidden", "backline"]),
    );
  });

  it("plays one exhausted Gold token per turn while at a battlefield", () => {
    const game = makeGame(
      {
        p1: { base: [pyke.id], hand: [vengeance.id, vengeance.id] },
        p2: { base: [poro.id, poro.id] },
      },
      defs,
    );
    const [self] = namedIn(game, "p1", "base", pyke.id);
    placeAt(game, 0, "p1", [self!]);
    const [first, second] = namedIn(game, "p2", "base", poro.id);
    killWith(game, first!);
    expect(namedIn(game, "p1", "base", goldId)).toHaveLength(1);
    expect(game.state.cards[namedIn(game, "p1", "base", goldId)[0]!]!.exhausted).toBe(true);
    killWith(game, second!);
    expect(namedIn(game, "p1", "base", goldId)).toHaveLength(1);
  });

  it("does not trigger while at the Base", () => {
    const game = makeGame(
      {
        p1: { base: [pyke.id], hand: [vengeance.id] },
        p2: { base: [poro.id] },
      },
      defs,
    );
    const [enemy] = namedIn(game, "p2", "base", poro.id);
    killWith(game, enemy!);
    expect(namedIn(game, "p1", "base", goldId)).toHaveLength(0);
  });

  it("does not trigger when a friendly unit dies", () => {
    const game = makeGame(
      {
        p1: { base: [pyke.id, sergeant.id], hand: [vengeance.id] },
        p2: { base: [poro.id] },
      },
      defs,
    );
    const [self] = namedIn(game, "p1", "base", pyke.id);
    const [friendly] = namedIn(game, "p1", "base", sergeant.id);
    placeAt(game, 0, "p1", [self!, friendly!]);
    killWith(game, friendly!);
    expect(namedIn(game, "p1", "base", goldId)).toHaveLength(0);
  });
});
