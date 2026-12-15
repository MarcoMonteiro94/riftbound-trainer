import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll, type Game } from "./helpers";

const forerunner = free("Ferrous Forerunner");
const sergeant = free("Vanguard Sergeant");
const vengeance = free("Vengeance");
const defs = defsOf(forerunner, sergeant, vengeance);

const mechs = (game: Game, seat: "p1" | "p2") => namedIn(game, seat, "base", "token:Mech");

function killWith(game: Game, target: string) {
  game.play(vengeance.id);
  if (game.state.pendingDecision?.kind === "chooseObjects") game.decide([target]);
  resolveAll(game);
}

describe("Ferrous Forerunner: [Deathknell] — Play two 3 Might Mech unit tokens to your base.", () => {
  it("is registered with the Deathknell effect", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Ferrous Forerunner")).toBe(true);
    expect(CARD_SCRIPTS["Ferrous Forerunner"]!.keywords?.[0]).toMatchObject({
      id: "deathknell",
      ability: {
        kind: "triggered",
        trigger: { event: "unitKilled", filter: { self: true } },
        effect: { kind: "playToken", token: "Mech", count: 2, location: "base" },
      },
    });
  });

  it("plays two 3 Might Mech tokens to its controller's base when it dies", () => {
    const game = makeGame({ p1: { base: [forerunner.id], hand: [vengeance.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", forerunner.id);
    killWith(game, unit!);
    expect(namedIn(game, "p1", "trash", forerunner.id)).toHaveLength(1);
    const tokens = mechs(game, "p1");
    expect(tokens).toHaveLength(2);
    for (const token of tokens) {
      expect(game.defs[game.state.cards[token]!.defId]).toMatchObject({
        might: 3,
        tags: ["Mech"],
      });
    }
    expect(mechs(game, "p2")).toHaveLength(0);
  });

  it("does not trigger when another unit dies", () => {
    const game = makeGame(
      { p1: { base: [forerunner.id, sergeant.id], hand: [vengeance.id] } },
      defs,
    );
    const [other] = namedIn(game, "p1", "base", sergeant.id);
    killWith(game, other!);
    expect(mechs(game, "p1")).toHaveLength(0);
    expect(namedIn(game, "p1", "base", forerunner.id)).toHaveLength(1);
  });
});
