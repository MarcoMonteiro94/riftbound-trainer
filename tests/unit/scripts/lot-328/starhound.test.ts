import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll, settle, toTrash } from "./helpers";

const starhound = free("Starhound");
const poro = free("Daring Poro");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const cull = free("Cull");
const defs = defsOf(starhound, poro, sergeant, gust, cull);

describe("Starhound: When you play me, return a Bird, Cat, Dog, or Poro from your trash to your hand.", () => {
  it("is registered with the play trigger over the four tags", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Starhound")).toBe(true);
    expect(CARD_SCRIPTS["Starhound"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            count: { exact: 1 },
            bind: "card",
            filter: {
              anyOf: ["Bird", "Cat", "Dog", "Poro"].map((tag) => ({
                type: "unit",
                zone: "trash",
                controller: "friendly",
                tags: [tag],
              })),
            },
          },
          { kind: "returnToHand", target: { bound: "card" } },
        ],
      },
    });
  });

  it("offers only friendly Bird/Cat/Dog/Poro units in your trash and returns the chosen one", () => {
    const game = makeGame(
      {
        p1: { hand: [starhound.id, poro.id, poro.id, sergeant.id, gust.id, cull.id] },
        p2: { hand: [poro.id] },
      },
      defs,
    );
    const [ownPoroA, ownPoroB] = namedIn(game, "p1", "hand", poro.id);
    const [ownSergeant] = namedIn(game, "p1", "hand", sergeant.id);
    const [ownSpell] = namedIn(game, "p1", "hand", gust.id);
    const [ownGear] = namedIn(game, "p1", "hand", cull.id);
    const [enemyPoro] = namedIn(game, "p2", "hand", poro.id);
    const trashedPoroA = toTrash(game, ownPoroA!, "p1");
    const trashedPoroB = toTrash(game, ownPoroB!, "p1");
    toTrash(game, ownSergeant!, "p1");
    toTrash(game, ownSpell!, "p1");
    toTrash(game, ownGear!, "p1");
    toTrash(game, enemyPoro!, "p2");
    game.play(starhound.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    const options = game.state.pendingDecision!.options as readonly string[];
    expect([...options].sort()).toEqual([trashedPoroA, trashedPoroB].sort());
    game.decide([trashedPoroA]);
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", poro.id)).toContain(trashedPoroB);
    expect(namedIn(game, "p1", "trash", sergeant.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", gust.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", cull.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "trash", poro.id)).toHaveLength(1);
  });

  it("plays without a decision when there is no matching card in your trash", () => {
    const game = makeGame(
      {
        p1: { hand: [starhound.id, gust.id] },
        p2: { base: [poro.id] },
      },
      defs,
    );
    const [spell] = namedIn(game, "p1", "hand", gust.id);
    toTrash(game, spell!, "p1");
    const [enemyPoro] = namedIn(game, "p2", "base", poro.id);
    toTrash(game, enemyPoro!, "p2");
    game.play(starhound.id);
    resolveAll(game);
    expect(game.state.pendingDecision).toBeNull();
    expect(namedIn(game, "p1", "base", starhound.id)).toHaveLength(1);
  });
});
