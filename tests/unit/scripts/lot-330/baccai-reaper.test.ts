import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, hasKeyword, keywordValue } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { attack, defsOf, free, makeGame, namedIn, placeAt, resolveAll, settle } from "./helpers";

const reaper = free("Baccai Reaper");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(reaper, sergeant);
const providers = DEFAULT_RULES.effectProviders;

function combat(fury: number) {
  const game = makeGame({ p1: { base: [reaper.id] }, p2: { base: [sergeant.id] } }, defs);
  const [attacker] = namedIn(game, "p1", "base", reaper.id);
  const [defender] = namedIn(game, "p2", "base", sergeant.id);
  placeAt(game, 0, "p2", [defender!]);
  game.edit((draft) => {
    draft.runePools.p1.power.fury = fury;
  });
  attack(game, [attacker!]);
  settle(game);
  expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
  return { game, attacker: attacker! };
}

describe("Baccai Reaper: When I attack, you may pay [fury] to give me [Assault 2] this turn.", () => {
  it("is registered with the optional Fury attack trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Baccai Reaper")).toBe(true);
    expect(CARD_SCRIPTS["Baccai Reaper"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "combatStarted", role: "attacker", filter: { self: true } },
      optional: true,
      cost: { power: ["fury"] },
      effect: {
        kind: "grantKeyword",
        target: "self",
        keyword: "assault",
        value: 2,
        duration: "thisTurn",
      },
    });
  });

  it("pays Fury to give itself Assault 2 this turn", () => {
    const { game, attacker } = combat(1);
    game.decide(true);
    resolveAll(game);
    expect(game.state.runePools.p1.power.fury ?? 0).toBe(0);
    expect(hasKeyword(game.state, game.defs, attacker, "assault", providers)).toBe(true);
    expect(keywordValue(game.state, game.defs, attacker, "assault", providers)).toBe(2);
  });

  it("declining or lacking Fury gives no Assault", () => {
    const declined = combat(1);
    declined.game.decide(false);
    resolveAll(declined.game);
    expect(
      hasKeyword(declined.game.state, declined.game.defs, declined.attacker, "assault", providers),
    ).toBe(false);
    expect(declined.game.state.runePools.p1.power.fury).toBe(1);

    const broke = combat(0);
    expect(broke.game.state.pendingDecision).toMatchObject({ kind: "yesNo", options: [false] });
    broke.game.decide(false);
    resolveAll(broke.game);
    expect(
      hasKeyword(broke.game.state, broke.game.defs, broke.attacker, "assault", providers),
    ).toBe(false);
  });
});
