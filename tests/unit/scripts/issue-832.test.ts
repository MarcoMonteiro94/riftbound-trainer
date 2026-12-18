import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  dummy,
  free,
  makeGame,
  mightOf,
  namedIn,
  placeAt,
  runCombat,
  type Game,
} from "./lot-344/helpers";
import type { CardInstanceId } from "@/lib/sim/engine";

const gauntlets = free("Hextech Gauntlets");
const poro = free("Pouty Poro");
const drawCard = free("Daring Poro");
const weak = dummy("weak", 2);
const sturdy = dummy("sturdy", 3);
const defs = defsOf(gauntlets, poro, weak, sturdy, drawCard);

const DECK = Array<string>(6).fill(drawCard.id);

/** p1 with Pouty Poro (2 Might) wearing Hextech Gauntlets (+3 Might = 5), facing `defender`. */
function equipped(defender: string): { game: Game; unit: CardInstanceId } {
  const game = makeGame(
    {
      p1: { base: [poro.id, gauntlets.id], mainDeck: DECK },
      p2: { base: [defender], mainDeck: DECK },
    },
    defs,
  );
  const [unit] = namedIn(game, "p1", "base", poro.id);
  const [gear] = namedIn(game, "p1", "base", gauntlets.id);
  game.edit((draft) => {
    draft.cards[gear!]!.attachedTo = unit!;
    (draft.cards[unit!]!.attachments ??= []).push(gear!);
  });
  return { game, unit: unit! };
}

function attackDefender(game: Game, unit: CardInstanceId, defender: string): void {
  const [enemy] = namedIn(game, "p2", "base", defender);
  placeAt(game, 0, "p2", [enemy!]);
  runCombat(game, [unit], 0);
}

describe("Hextech Gauntlets: When I conquer, if you assigned 3 or more excess damage, draw 1.", () => {
  it("registers the printed effect text as an attached conquer trigger", () => {
    expect(CARD_SCRIPTS["Hextech Gauntlets"]!.effectText?.[0]).toMatchObject({
      kind: "triggered",
      trigger: {
        event: "scored",
        method: "conquer",
        filter: { self: true },
        condition: {
          kind: "excessDamageAssigned",
          whose: "you",
          compare: { op: "gte", value: 3 },
        },
      },
      effect: { kind: "draw", amount: 1 },
    });
  });

  it("draws 1 when the equipped unit conquers with 3 or more excess damage", () => {
    const { game, unit } = equipped(weak.id);
    expect(mightOf(game, unit)).toBe(5);
    const handBefore = game.state.players.p1.hand.length;
    attackDefender(game, unit, weak.id);
    expect(game.state.players.p1.hand).toHaveLength(handBefore + 1);
  });

  it("does not draw when the equipped unit conquers with less than 3 excess damage", () => {
    const { game, unit } = equipped(sturdy.id);
    const handBefore = game.state.players.p1.hand.length;
    attackDefender(game, unit, sturdy.id);
    expect(game.state.players.p1.hand).toHaveLength(handBefore);
  });
});
