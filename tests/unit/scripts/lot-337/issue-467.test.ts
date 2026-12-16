import { describe, expect, it } from "vitest";
import { evaluateAmount, matchesFilter, DEFAULT_RULES, type EvalContext } from "@/lib/sim/engine";
import { effectOpSchema, objectFilterSchema, buildScriptMap } from "@/lib/sim/scripts";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { CARD_SCRIPT_MODULES } from "@/lib/sim/scripts/cards/modules";
import { defsOf, free, makeGame, namedIn } from "./helpers";

const LOT = [
  "Bullet Time",
  "Guerilla Warfare",
  "Teemo - Swift Scout",
  "Baited Hook",
  "Teemo - Strategist",
];

describe("issue #467: DSL gaps from lot #337", () => {
  it("accepts the hideCost op and rejects empty or incomplete forms", () => {
    expect(effectOpSchema.safeParse({ kind: "hideCost", ignore: true }).success).toBe(true);
    expect(effectOpSchema.safeParse({ kind: "hideCost", alternative: { energy: 1 } }).success).toBe(
      true,
    );
    expect(effectOpSchema.safeParse({ kind: "hideCost" }).success).toBe(false);
    expect(
      effectOpSchema.safeParse({ kind: "hideCost", alternative: { energy: 1 }, extra: true })
        .success,
    ).toBe(false);
  });

  it("accepts the mainDeck filter zone and the offset of bound comparisons", () => {
    expect(objectFilterSchema.safeParse({ zone: "mainDeck" }).success).toBe(true);
    expect(
      objectFilterSchema.safeParse({
        mightVsBound: { op: "lte", bound: { bound: "killed" }, offset: 1 },
      }).success,
    ).toBe(true);
    expect(
      objectFilterSchema.safeParse({
        mightVsBound: { op: "lte", bound: { bound: "killed" }, offset: 1.5 },
      }).success,
    ).toBe(false);
  });

  it("registers the five scripts and marks them Trainer-ready", () => {
    const modules = CARD_SCRIPT_MODULES.filter((module) =>
      LOT.includes((module as { name: string }).name),
    );
    expect(modules).toHaveLength(LOT.length);
    expect(Object.keys(buildScriptMap(modules)).sort()).toEqual([...LOT].sort());
    for (const name of LOT) expect(Object.hasOwn(CARD_SCRIPTS, name), name).toBe(true);
  });

  it("counts mainDeck cards bound by reveal and compares Might with an offset", () => {
    const teemo = free("Teemo - Strategist");
    const hidden = free("Teemo - Scout");
    const poro = free("Daring Poro");
    const defs = defsOf(teemo, hidden, poro);
    const game = makeGame(
      {
        p1: { mainDeck: [hidden.id, poro.id, hidden.id], base: [poro.id] },
        p2: { base: [poro.id] },
      },
      defs,
    );
    const [hiddenInDeck] = namedIn(game, "p1", "mainDeck", hidden.id);
    const [poroOnBoard] = namedIn(game, "p1", "base", poro.id);
    const ctx = (bindings: EvalContext["bindings"]): EvalContext => ({
      defs: game.defs,
      rules: DEFAULT_RULES,
      source: null,
      controller: "p1",
      bindings,
    });
    const deckCount = evaluateAmount(
      game.state,
      {
        countOf: {
          zone: "mainDeck",
          in: { bound: "revealed" },
          keyword: "hidden",
        },
      },
      ctx({
        revealed: namedIn(game, "p1", "mainDeck", hidden.id).concat(
          game.state.players.p1.mainDeck.filter((id) => game.state.cards[id]!.defId === poro.id),
        ),
      }),
    );
    expect(deckCount).toBe(2);
    expect(
      matchesFilter(
        game.state,
        hiddenInDeck!,
        { zone: "mainDeck", in: { bound: "revealed" }, keyword: "hidden" },
        ctx({
          revealed: [
            hiddenInDeck!,
            ...game.state.players.p1.mainDeck.filter((id) => id !== hiddenInDeck!),
          ],
        }),
      ),
    ).toBe(true);
    expect(
      matchesFilter(
        game.state,
        poroOnBoard!,
        {
          type: "unit",
          mightVsBound: { op: "lte", bound: { bound: "killed" }, offset: 1 },
        },
        ctx({ killed: [poroOnBoard!] }),
      ),
    ).toBe(true);
  });
});
