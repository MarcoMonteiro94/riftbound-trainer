import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, keywordsOf } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll, type Game } from "./helpers";

const dredger = free("Carrion Dredger");
const sergeant = free("Vanguard Sergeant");
const vengeance = free("Vengeance");
const defs = defsOf(dredger, sergeant, vengeance);
const providers = DEFAULT_RULES.effectProviders;

function killWith(game: Game, target: string) {
  game.play(vengeance.id);
  if (game.state.pendingDecision?.kind === "chooseObjects") game.decide([target]);
  resolveAll(game);
}

describe("Carrion Dredger: [Deathknell][>] Play a 1 Might Bird unit token with [Deflect] to your base.", () => {
  it("is registered with the Deathknell Bird token effect", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Carrion Dredger")).toBe(true);
    expect(CARD_SCRIPTS["Carrion Dredger"]!.keywords?.[0]).toMatchObject({
      id: "deathknell",
      ability: {
        trigger: { event: "unitKilled", filter: { self: true } },
        effect: {
          kind: "playToken",
          token: "Bird",
          count: 1,
          location: "base",
          keywords: [{ id: "deflect" }],
        },
      },
    });
  });

  it("plays a 1 Might Bird token with Deflect to its controller's base when it dies", () => {
    const game = makeGame({ p1: { base: [dredger.id], hand: [vengeance.id] }, p2: {} }, defs);
    const [unit] = namedIn(game, "p1", "base", dredger.id);
    killWith(game, unit!);
    const birds = namedIn(game, "p1", "base", "token:Bird");
    expect(birds).toHaveLength(1);
    const bird = birds[0]!;
    expect(game.state.cards[bird]).toMatchObject({ token: true, controller: "p1" });
    expect(game.defs[game.state.cards[bird]!.defId]).toMatchObject({ name: "Bird", might: 1 });
    expect(
      keywordsOf(game.state, game.defs, bird, providers).some(({ id }) => id === "deflect"),
    ).toBe(true);
    expect(namedIn(game, "p2", "base", "token:Bird")).toHaveLength(0);
  });

  it("does not trigger when another unit dies", () => {
    const game = makeGame(
      { p1: { base: [dredger.id, sergeant.id], hand: [vengeance.id] }, p2: {} },
      defs,
    );
    const [other] = namedIn(game, "p1", "base", sergeant.id);
    killWith(game, other!);
    expect(namedIn(game, "p1", "base", "token:Bird")).toHaveLength(0);
  });
});
