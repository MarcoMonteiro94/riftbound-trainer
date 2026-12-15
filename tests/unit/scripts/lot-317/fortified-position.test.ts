import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, keywordsOf } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  attack,
  becomeField,
  defsOf,
  field,
  free,
  makeGame,
  namedIn,
  optionsOf,
  placeAt,
  resolveAll,
  settle,
  type Game,
} from "./helpers";

const fortified = free("Fortified Position");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(fortified, sergeant, gust);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);
const keywords = (game: Game, id: string) =>
  keywordsOf(game.state, game.defs, id as never, providers);

function staged() {
  const game = makeGame(
    {
      p1: { base: [sergeant.id] },
      p2: { base: [sergeant.id, sergeant.id], mainDeck: Array<string>(6).fill(gust.id) },
    },
    defs,
  );
  becomeField(game, 0, "Fortified Position", "p2");
  const [defender, reserve] = namedIn(game, "p2", "base", sergeant.id);
  placeAt(game, 0, "p2", [defender!]);
  const [attacker] = namedIn(game, "p1", "base", sergeant.id);
  return { game, attacker: attacker!, defender: defender!, reserve: reserve! };
}

describe("Fortified Position: When you defend here, choose a unit. It gains [Shield 2] this combat.", () => {
  it("is registered with a defend trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Fortified Position")).toBe(true);
    expect(CARD_SCRIPTS["Fortified Position"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "combatStarted", role: "defender", player: "opponent", here: true },
    });
  });

  it("asks the defender for any unit and gives it Shield 2 this combat", () => {
    const { game, attacker, defender, reserve } = staged();
    attack(game, [attacker]);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p2" });
    expect([...optionsOf(game)].sort()).toEqual([attacker, defender, reserve].sort());
    game.decide([defender]);
    resolveAll(game);
    expect(keywords(game, defender)).toContainEqual({ id: "shield", value: 2 });
    expect(mightOf(game, defender)).toBe(6);
    expect(game.state.effects).toContainEqual(expect.objectContaining({ duration: "thisCombat" }));
  });

  it("does not trigger outside combat (moving to an open battlefield)", () => {
    const game = makeGame(
      {
        p1: { base: [sergeant.id] },
        p2: { base: [sergeant.id], mainDeck: Array<string>(6).fill(gust.id) },
      },
      defs,
    );
    becomeField(game, 0, "Fortified Position", null);
    const [attacker] = namedIn(game, "p1", "base", sergeant.id);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [attacker!],
      destination: { kind: "battlefield", id: field(game, 0).card },
    });
    settle(game);
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
  });
});
