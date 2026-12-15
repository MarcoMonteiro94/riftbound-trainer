import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, hashState, type CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  opponentsTurn,
  optionsOf,
  placeAt,
  settle,
  type Game,
} from "./helpers";

const siphon = free("Siphon Power");
const sergeant = free("Vanguard Sergeant");
const cithria = def("Cithria of Cloudfield"); // 1 Might
const fieldGust = free("Gust");
const defs = defsOf(siphon, sergeant, cithria, fieldGust);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: CardInstanceId) => getMight(game.state, game.defs, id, providers);

function castSiphon(game: Game, field: string) {
  game.play(siphon.id);
  expect(optionsOf(game)).toContain(field);
  game.decide([field]);
  settle(game);
}

describe("Siphon Power: [Reaction]. Choose a battlefield. Give friendly units there +1 Might this turn and enemy units there -1 Might this turn, to a minimum of 1 Might.", () => {
  it("is registered", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Siphon Power")).toBe(true);
  });

  it("applies +1 to friendly units there and -1 to enemy units there", () => {
    const game = makeGame(
      {
        p1: { hand: [siphon.id], base: [sergeant.id] },
        p2: { base: [sergeant.id, cithria.id] },
      },
      defs,
    );
    const [ally] = namedIn(game, "p1", "base", sergeant.id);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    const [weak] = namedIn(game, "p2", "base", cithria.id);
    placeAt(game, 0, "p1", [ally!, enemy!, weak!]);
    const field = game.state.battlefields[0]!.card;
    castSiphon(game, field);
    expect(mightOf(game, ally!)).toBe(5);
    expect(mightOf(game, enemy!)).toBe(3);
    expect(mightOf(game, weak!)).toBe(1);
  });

  it("leaves units at the other battlefield untouched", () => {
    const game = makeGame(
      {
        p1: { hand: [siphon.id], base: [sergeant.id, sergeant.id] },
        p2: { base: [sergeant.id, sergeant.id] },
      },
      defs,
    );
    const [allyHere, allyAway] = namedIn(game, "p1", "base", sergeant.id);
    const [enemyHere, enemyAway] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p1", [allyHere!]);
    placeAt(game, 0, "p2", [enemyHere!]);
    placeAt(game, 1, "p2", [enemyAway!]);
    game.edit((draft) => {
      draft.players.p1.base = draft.players.p1.base.filter((id) => id !== allyAway);
      draft.battlefields[1]!.units.push(allyAway!);
    });
    castSiphon(game, game.state.battlefields[0]!.card);
    expect(mightOf(game, allyHere!)).toBe(5);
    expect(mightOf(game, enemyHere!)).toBe(3);
    expect(mightOf(game, allyAway!)).toBe(4);
    expect(mightOf(game, enemyAway!)).toBe(4);
  });

  it("is a Reaction: playable on the opponent's turn", () => {
    const game = makeGame(
      { p1: { hand: [siphon.id], base: [sergeant.id] }, p2: { base: [sergeant.id] } },
      defs,
    );
    const [ally] = namedIn(game, "p1", "base", sergeant.id);
    placeAt(game, 0, "p1", [ally!]);
    opponentsTurn(game);
    castSiphon(game, game.state.battlefields[0]!.card);
    expect(mightOf(game, ally!)).toBe(5);
  });

  it("ends at the end of the turn", () => {
    const game = makeGame(
      { p1: { hand: [siphon.id], base: [sergeant.id] }, p2: { base: [sergeant.id] } },
      defs,
    );
    const [ally] = namedIn(game, "p1", "base", sergeant.id);
    placeAt(game, 0, "p1", [ally!]);
    castSiphon(game, game.state.battlefields[0]!.card);
    expect(mightOf(game, ally!)).toBe(5);
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    expect(mightOf(game, ally!)).toBe(4);
  });

  it("replays to the same state", () => {
    const run = () => {
      const game = makeGame(
        { p1: { hand: [siphon.id], base: [sergeant.id] }, p2: { base: [sergeant.id] } },
        defs,
      );
      const [ally] = namedIn(game, "p1", "base", sergeant.id);
      placeAt(game, 0, "p1", [ally!]);
      castSiphon(game, game.state.battlefields[0]!.card);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
