import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import { HIDDEN_DEF_ID, hashState, projectState } from "@/lib/sim/engine";
import { buildScriptMap } from "@/lib/sim/scripts";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { CARD_SCRIPT_MODULES } from "@/lib/sim/scripts/cards/modules";
import {
  def,
  defsOf,
  driveWith,
  field,
  free,
  makeGame,
  namedIn,
  placeAt,
  type Game,
} from "./helpers";

const LOT = ["LeBlanc - Everywhere At Once", "Lillia - Fae Fawn"];

describe("lot #329 blocked cards now closed by #421", () => {
  it("both scripts pass buildScriptMap and are registered by name", () => {
    const modules = CARD_SCRIPT_MODULES.filter((module) =>
      LOT.includes((module as { name: string }).name),
    );
    expect(modules).toHaveLength(LOT.length);
    expect(Object.keys(buildScriptMap(modules)).sort()).toEqual([...LOT].sort());
    for (const name of LOT) expect(Object.hasOwn(CARD_SCRIPTS, name), name).toBe(true);
  });

  it("rules-support marks both cards Trainer-ready", () => {
    for (const name of LOT) {
      const card = findCatalogCard(name)!;
      expect(hasRulesScript(name), name).toBe(true);
      expect(cardRulesSupport(card), name).toBe(true);
    }
  });

  it("replays deterministically and keeps hidden hands and facedown cards hidden", () => {
    const lillia = free("Lillia - Fae Fawn");
    const leblanc = free("LeBlanc - Everywhere At Once");
    const gust = free("Gust");
    const defs = defsOf(lillia, leblanc, gust, def("Mind Rune"));

    const hidden = makeGame(
      { p1: { hand: [lillia.id, leblanc.id] }, p2: { hand: [lillia.id] } },
      defs,
    );
    const opponent = projectState(hidden.state, "p2");
    for (const handle of opponent.players.p1.hand) {
      expect(opponent.cards[handle]).toMatchObject({ defId: HIDDEN_DEF_ID });
    }
    for (const real of hidden.state.players.p1.hand) {
      expect(opponent.cards[real]).toBeUndefined();
    }

    const run = () => {
      const game = makeGame(
        {
          p1: {
            base: [lillia.id, leblanc.id],
            mainDeck: Array<string>(6).fill(gust.id),
          },
          p2: { mainDeck: Array<string>(6).fill(gust.id) },
        },
        defs,
      );
      const [lilliaId] = namedIn(game, "p1", "base", lillia.id);
      const [leblancId] = namedIn(game, "p1", "base", leblanc.id);
      game.apply({
        type: "standardMove",
        seat: "p1",
        unitIds: [lilliaId!],
        destination: { kind: "battlefield", id: field(game, 0).card },
      });
      resolveAllSafe(game);
      game.apply({ type: "passFocus", seat: "p1" });
      game.apply({ type: "passFocus", seat: "p2" });
      resolveAllSafe(game);
      placeAt(game, 0, "p1", [leblancId!]);
      game.apply({ type: "endTurn", seat: "p1" });
      resolveAllSafe(game);
      game.apply({ type: "endTurn", seat: "p2" });
      resolveAllSafe(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});

function resolveAllSafe(game: Game) {
  driveWith(game, (decision) => {
    if (decision.kind === "orderItems") return decision.options as string[];
    if (decision.kind === "yesNo") return false;
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
}
