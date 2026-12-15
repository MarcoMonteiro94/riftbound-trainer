import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  answer,
  becomeField,
  chaosRune,
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
  settle,
  type Game,
} from "./helpers";

const peak = free("Startipped Peak");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(peak, sergeant, gust, chaosRune);

function hold(runes = 3) {
  const game = makeGame(
    {
      p1: {
        base: [sergeant.id],
        runeDeck: Array<string>(runes).fill(chaosRune.id),
        mainDeck: Array<string>(8).fill(gust.id),
      },
      p2: { mainDeck: Array<string>(8).fill(gust.id) },
    },
    defs,
  );
  becomeField(game, 0, "Startipped Peak", "p1");
  const [unit] = namedIn(game, "p1", "base", sergeant.id);
  placeAt(game, 0, "p1", [unit!]);
  game.apply({ type: "endTurn", seat: "p1" });
  settle(game);
  game.apply({ type: "endTurn", seat: "p2" });
  settle(game);
  return { game };
}

const runesInBase = (game: Game) =>
  game.state.players.p1.base.filter((id) => game.state.cards[id]!.defId === chaosRune.id);
const exhaustedRunes = (game: Game) =>
  runesInBase(game).filter((id) => game.state.cards[id]!.exhausted);

describe("Startipped Peak: When you hold here, you may channel 1 rune exhausted.", () => {
  it("is registered with the hold trigger and may channel", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Startipped Peak")).toBe(true);
    expect(CARD_SCRIPTS["Startipped Peak"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "scored", method: "hold", player: "you", here: true },
      effect: { kind: "may", step: { kind: "channel", amount: 1, exhausted: true } },
    });
  });

  it("accepted, channels 1 exhausted rune at the control of the holder", () => {
    const { game } = hold();
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    answer(game, true);
    resolveAll(game);
    expect(exhaustedRunes(game)).toHaveLength(1);
    expect(runesInBase(game)).toHaveLength(3);
    expect(game.state.players.p1.runeDeck).toHaveLength(0);
  });

  it("declined, channels nothing (only the turn's own Channel Phase)", () => {
    const { game } = hold();
    answer(game, false);
    resolveAll(game);
    expect(exhaustedRunes(game)).toHaveLength(0);
    expect(runesInBase(game)).toHaveLength(2);
    expect(game.state.players.p1.runeDeck).toHaveLength(1);
  });

  it("with an empty rune deck, channels nothing", () => {
    const { game } = hold(0);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    answer(game, true);
    resolveAll(game);
    expect(runesInBase(game)).toHaveLength(0);
  });
});
