import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { answer, defsOf, free, makeGame, namedIn, optionsOf, resolveAll, toTrash } from "./helpers";

const spell = free("Shadows of the Past");
const poro = free("Daring Poro");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const gear = free("Hunter's Machete");
const defs = defsOf(spell, poro, sergeant, gust, gear);

describe("Shadows of the Past: Return up to 2 units from trashes to their owners' hands.", () => {
  it("is registered with up-to-2 units from trash", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Shadows of the Past")).toBe(true);
    expect(CARD_SCRIPTS["Shadows of the Past"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "choose", filter: { type: "unit", zone: "trash" }, count: { upTo: 2 } },
        { kind: "returnToHand", target: { bound: "units" } },
      ],
    });
  });

  it("returns up to 2 units from either trash to their owners' hands, never spells or gear", () => {
    const game = makeGame(
      {
        p1: { hand: [spell.id, poro.id, gust.id, gear.id] },
        p2: { hand: [sergeant.id] },
      },
      defs,
    );
    const [ownPoro] = namedIn(game, "p1", "hand", poro.id);
    const [ownSpell] = namedIn(game, "p1", "hand", gust.id);
    const [ownGear] = namedIn(game, "p1", "hand", gear.id);
    const [enemy] = namedIn(game, "p2", "hand", sergeant.id);
    const trashedPoro = toTrash(game, ownPoro!, "p1");
    const trashedEnemy = toTrash(game, enemy!, "p2");
    toTrash(game, ownSpell!, "p1");
    toTrash(game, ownGear!, "p1");
    game.play(spell.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    const offered = optionsOf(game);
    expect([...offered].sort()).toEqual([trashedPoro, trashedEnemy].sort());
    answer(game, [trashedPoro, trashedEnemy]);
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "hand", sergeant.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", gust.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", gear.id)).toHaveLength(1);
  });

  it("allows returning zero units", () => {
    const game = makeGame({ p1: { hand: [spell.id, poro.id] }, p2: { hand: [sergeant.id] } }, defs);
    const trashedPoro = toTrash(game, namedIn(game, "p1", "hand", poro.id)[0]!, "p1");
    toTrash(game, namedIn(game, "p2", "hand", sergeant.id)[0]!, "p2");
    game.play(spell.id);
    answer(game, []);
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", poro.id)).toHaveLength(0);
    expect(game.state.players.p1.trash).toContain(trashedPoro);
  });
});
