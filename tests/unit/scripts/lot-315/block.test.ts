import { describe, expect, it } from "vitest";
import {
  DEFAULT_RULES,
  HIDDEN_DEF_ID,
  keywordsOf,
  projectState,
  type CardInstanceId,
} from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  baseOf,
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  optionsOf,
  rejectionOf,
  placeAt,
  resolveAll,
  rune,
  type Game,
} from "./helpers";

const block = free("Block");
const sergeant = free("Vanguard Sergeant");
const poro = free("Vanguard Sergeant");
const defs = defsOf(block, sergeant, poro, rune);
const providers = DEFAULT_RULES.effectProviders;

const keywordsOfCard = (game: Game, id: CardInstanceId) =>
  keywordsOf(game.state, game.defs, id, providers);

describe("Block: [Hidden]. [Action]. Give a unit [Shield 3] and [Tank] this turn.", () => {
  it("is registered, keeps [Action] and carries [Hidden]", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Block")).toBe(true);
    expect(CARD_SCRIPTS["Block"]!.keywords).toEqual([{ id: "hidden" }]);
    expect(def("Block").keywords).toEqual([{ id: "action" }]);
  });

  it("gives the chosen unit Shield 3 and Tank until the end of the turn", () => {
    const game = makeGame(
      { p1: { hand: [block.id], base: [poro.id] }, p2: { base: [sergeant.id] } },
      defs,
    );
    const [friendly] = namedIn(game, "p1", "base", poro.id);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    game.play(block.id);
    expect([...optionsOf(game)].sort()).toEqual([friendly!, enemy!].sort());
    game.decide([enemy!]);
    resolveAll(game);
    expect(keywordsOfCard(game, enemy!)).toEqual(
      expect.arrayContaining([{ id: "shield", value: 3 }, { id: "tank" }]),
    );
    expect(keywordsOfCard(game, friendly!)).toEqual([]);
    game.apply({ type: "endTurn", seat: "p1" });
    expect(keywordsOfCard(game, enemy!)).toEqual([]);
  });

  it("rejects the play with no unit on the board", () => {
    const game = makeGame({ p1: { hand: [block.id] } }, defs);
    expect(rejectionOf(() => game.play(block.id)).code).toBe("no_legal_targets");
  });

  it("can be hidden and stays hidden from the opponent", () => {
    const game = makeGame(
      {
        p1: { hand: [block.id], base: [sergeant.id], runes: [rune.id] },
        p2: { mainDeck: [sergeant.id] },
      },
      defs,
    );
    const card = baseOf(game, "p1").find((id) => game.state.cards[id]!.defId === rune.id)!;
    const hiddenCard = game.state.players.p1.hand[0]!;
    const field = game.state.battlefields[0]!.card;
    const [unit] = namedIn(game, "p1", "base", sergeant.id);
    placeAt(game, 0, "p1", [unit!]);
    game.apply({
      type: "hide",
      seat: "p1",
      cardId: hiddenCard,
      battlefieldId: field,
      payWith: [{ runeId: card, ability: "recycle" }],
    });
    const facedown = game.state.battlefields[0]!.facedown!;
    expect(game.state.cards[facedown]!.defId).toBe(block.id);
    expect(projectState(game.state, "p1").cards[facedown]!.defId).toBe(block.id);
    const opponent = projectState(game.state, "p2");
    const shown = opponent.battlefields[0]!.facedown!;
    expect(shown).not.toBe(facedown);
    expect(opponent.cards[shown]!.defId).toBe(HIDDEN_DEF_ID);
  });
});
