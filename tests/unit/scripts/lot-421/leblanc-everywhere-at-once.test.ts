import { describe, expect, it } from "vitest";
import type { CardDefinition } from "@/lib/sim/engine";
import type { CardScript } from "@/lib/sim/scripts/schema";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, driveWith, field, free, makeGame, namedIn, placeAt, type Game } from "./helpers";

const leblanc = free("LeBlanc - Everywhere At Once");
const gust = free("Gust");

const tempUnit: CardDefinition = {
  id: "temp-unit-test",
  name: "Temp Unit Test",
  type: "unit",
  domains: ["mind"],
  energyCost: 0,
  powerCost: [],
  might: 2,
  tags: [],
  keywords: [{ id: "temporary" }],
};

const otherUnit: CardDefinition = {
  id: "other-unit-test",
  name: "Other Unit Test",
  type: "unit",
  domains: ["mind"],
  energyCost: 0,
  powerCost: [],
  might: 2,
  tags: [],
};

const defs = defsOf(leblanc, tempUnit, otherUnit, gust);

function unitAt(game: Game, id: ReturnType<typeof namedIn>[number]) {
  return game.state.cards[id]!;
}

/** Ends p1's turn and p2's turn, resolving p1's next Beginning Phase. */
function nextBeginning(game: Game) {
  game.apply({ type: "endTurn", seat: "p1" });
  driveWith(game, (decision) => {
    if (decision.kind === "orderItems") return decision.options as string[];
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
  game.apply({ type: "endTurn", seat: "p2" });
  driveWith(game, (decision) => {
    if (decision.kind === "orderItems") return decision.options as string[];
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
}

describe("LeBlanc - Everywhere At Once: [Backline]. Your [Temporary] effects at my battlefield don't trigger.", () => {
  it("is registered with Backline and the Temporary suppression passive", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "LeBlanc - Everywhere At Once")).toBe(true);
    expect(CARD_SCRIPTS["LeBlanc - Everywhere At Once"]!.keywords).toEqual([{ id: "backline" }]);
    expect(CARD_SCRIPTS["LeBlanc - Everywhere At Once"]!.abilities).toMatchObject([
      {
        kind: "passive",
        effects: [
          {
            affects: { player: "you" },
            op: { kind: "suppressTrigger", keyword: "temporary", at: "here" },
            duration: "whileSourceOnBoard",
          },
        ],
      },
    ]);
  });

  it("suppresses friendly Temporary triggers at LeBlanc's battlefield", () => {
    const game = makeGame(
      {
        p1: { base: [leblanc.id, tempUnit.id], mainDeck: Array<string>(4).fill(gust.id) },
        p2: { mainDeck: Array<string>(4).fill(gust.id) },
      },
      defs,
    );
    const [leblancId] = namedIn(game, "p1", "base", leblanc.id);
    const [tempId] = namedIn(game, "p1", "base", tempUnit.id);
    placeAt(game, 0, "p1", [leblancId!, tempId!]);
    nextBeginning(game);
    expect(unitAt(game, tempId!).controller).toBe("p1");
    expect(field(game, 0).units).toContain(tempId);
    expect(game.state.players.p1.trash).not.toContain(tempId);
  });

  it("does not suppress a friendly Temporary unit at the Base or another battlefield", () => {
    const game = makeGame(
      {
        p1: {
          base: [leblanc.id, tempUnit.id, tempUnit.id],
          mainDeck: Array<string>(4).fill(gust.id),
        },
        p2: { mainDeck: Array<string>(4).fill(gust.id) },
      },
      defs,
    );
    const [leblancId] = namedIn(game, "p1", "base", leblanc.id);
    const temps = namedIn(game, "p1", "base", tempUnit.id);
    placeAt(game, 0, "p1", [leblancId!]);
    placeAt(game, 1, "p1", [temps[1]!]);
    nextBeginning(game);
    expect(namedIn(game, "p1", "trash", tempUnit.id)).toHaveLength(2);
  });

  it("does not suppress an opponent's Temporary unit at LeBlanc's battlefield", () => {
    const game = makeGame(
      {
        p1: { base: [leblanc.id], mainDeck: Array<string>(4).fill(gust.id) },
        p2: { base: [tempUnit.id], mainDeck: Array<string>(4).fill(gust.id) },
      },
      defs,
    );
    const [leblancId] = namedIn(game, "p1", "base", leblanc.id);
    const [enemyTemp] = namedIn(game, "p2", "base", tempUnit.id);
    placeAt(game, 0, "p1", [leblancId!, enemyTemp!]);
    // p2's unit is now at the battlefield controlled by p1; the p2 Beginning Phase kills it.
    nextBeginning(game);
    expect(namedIn(game, "p2", "trash", tempUnit.id)).toHaveLength(1);
  });

  it("does nothing while LeBlanc is at the Base", () => {
    const game = makeGame(
      {
        p1: { base: [leblanc.id, tempUnit.id], mainDeck: Array<string>(4).fill(gust.id) },
        p2: { mainDeck: Array<string>(4).fill(gust.id) },
      },
      defs,
    );
    const [leblancId] = namedIn(game, "p1", "base", leblanc.id);
    const [tempId] = namedIn(game, "p1", "base", tempUnit.id);
    placeAt(game, 0, "p1", [leblancId!, tempId!]);
    game.edit((draft) => {
      // Move LeBlanc back to its Base while keeping the Temporary unit at the battlefield.
      draft.players.p1.base.push(leblancId!);
      draft.battlefields[0]!.units = draft.battlefields[0]!.units.filter((id) => id !== leblancId);
    });
    nextBeginning(game);
    expect(namedIn(game, "p1", "trash", tempUnit.id)).toHaveLength(1);
  });

  it("suppresses every keyword trigger of the player when no keyword is named", () => {
    const suppressor: CardDefinition = {
      ...otherUnit,
      id: "suppressor-test",
      name: "Suppressor Test",
    };
    const suppressorScript = {
      name: "Suppressor Test",
      abilities: [
        {
          id: "suppressAll",
          kind: "passive",
          effects: [
            {
              affects: { player: "you" },
              op: { kind: "suppressTrigger" },
              duration: "whileSourceOnBoard",
            },
          ],
        },
      ],
    } satisfies CardScript;
    const game = makeGame(
      {
        p1: {
          base: [suppressor.id, tempUnit.id, tempUnit.id],
          mainDeck: Array<string>(4).fill(gust.id),
        },
        p2: { mainDeck: Array<string>(4).fill(gust.id) },
      },
      defsOf(suppressor, tempUnit, gust),
      [suppressorScript],
    );
    const [suppressorId] = namedIn(game, "p1", "base", suppressor.id);
    placeAt(game, 0, "p1", [suppressorId!]);
    nextBeginning(game);
    expect(namedIn(game, "p1", "trash", tempUnit.id)).toHaveLength(0);
    expect(namedIn(game, "p1", "base", tempUnit.id)).toHaveLength(2);
  });

  it("only suppresses the keyword it names", () => {
    const suppressor: CardDefinition = {
      ...otherUnit,
      id: "suppressor-deploy-test",
      name: "Suppressor Deploy Test",
    };
    const suppressorScript = {
      name: "Suppressor Deploy Test",
      abilities: [
        {
          id: "suppressDeploy",
          kind: "passive",
          effects: [
            {
              affects: { player: "you" },
              op: { kind: "suppressTrigger", keyword: "deploy" },
              duration: "whileSourceOnBoard",
            },
          ],
        },
      ],
    } satisfies CardScript;
    const game = makeGame(
      {
        p1: {
          base: [suppressor.id, tempUnit.id],
          mainDeck: Array<string>(4).fill(gust.id),
        },
        p2: { mainDeck: Array<string>(4).fill(gust.id) },
      },
      defsOf(suppressor, tempUnit, gust),
      [suppressorScript],
    );
    nextBeginning(game);
    expect(namedIn(game, "p1", "trash", tempUnit.id)).toHaveLength(1);
  });

  it("also stops LeBlanc's own Temporary trigger at its battlefield", () => {
    const tempLeblanc: CardDefinition = {
      ...leblanc,
      keywords: [{ id: "temporary" }],
    };
    const game = makeGame(
      {
        p1: { base: [tempLeblanc.id], mainDeck: Array<string>(4).fill(gust.id) },
        p2: { mainDeck: Array<string>(4).fill(gust.id) },
      },
      defsOf(tempLeblanc, gust),
    );
    const [leblancId] = namedIn(game, "p1", "base", tempLeblanc.id);
    placeAt(game, 0, "p1", [leblancId!]);
    nextBeginning(game);
    expect(field(game, 0).units).toContain(leblancId);
    expect(namedIn(game, "p1", "trash", tempLeblanc.id)).toHaveLength(0);
  });
});
