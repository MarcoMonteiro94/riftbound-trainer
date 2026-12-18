import { describe, expect, it } from "vitest";
import {
  conquerWith,
  defsOf,
  free,
  makeGame,
  mightOf,
  namedIn,
  placeAt,
  becomeField,
  resolveAll,
  rune,
  settle,
  type Game,
} from "./lot-336/helpers";
import type { CardInstanceId } from "@/lib/sim/engine";

const bearer = free("Vanguard Sergeant");
const gust = free("Gust");
const brutalizer = free("Brutalizer");
const skyfall = free("Skyfall of Areion");
const warmog = free("Warmog's Armor");
const trinity = free("Trinity Force");
const defs = defsOf(bearer, gust, rune, brutalizer, skyfall, warmog, trinity);

function setup(...gear: string[]) {
  const ids = gear.map((name) => free(name).id);
  const game = makeGame(
    {
      p1: {
        base: [bearer.id, bearer.id, ...ids],
        mainDeck: Array<string>(6).fill(gust.id),
        runeDeck: Array<string>(4).fill(rune.id),
      },
      p2: { mainDeck: Array<string>(6).fill(gust.id) },
    },
    defs,
  );
  const [unit, other] = namedIn(game, "p1", "base", bearer.id);
  return { game, unit: unit!, other: other!, gear: ids };
}

function gearOf(game: Game, name: string): CardInstanceId {
  return namedIn(game, "p1", "base", free(name).id)[0]!;
}

function equip(game: Game, gearId: CardInstanceId, unit: CardInstanceId, pay: () => void) {
  pay();
  game.apply({ type: "activateAbility", seat: "p1", sourceId: gearId, abilityId: "kw:equip:0" });
  if (game.state.pendingDecision !== null) game.decide([unit]);
  resolveAll(game);
}

function holdTurn(game: Game, unit: CardInstanceId) {
  becomeField(game, 0, "Vanguard Sergeant", "p1");
  placeAt(game, 0, "p1", [unit]);
  game.apply({ type: "endTurn", seat: "p1" });
  settle(game);
  game.apply({ type: "endTurn", seat: "p2" });
  settle(game);
  resolveAll(game);
}

// Brutalizer's printed Might Bonus is +1 (#777); the +2 of its text comes on top of it.
const PRINTED_BONUS = 1;

describe("#726 Brutalizer: if this was attached to me this turn, +2 Might", () => {
  const pay = (game: Game) => () => {
    game.edit((draft) => {
      draft.runePools.p1.power.calm = 1;
    });
  };

  it("gives +2 Might the turn it is attached", () => {
    const { game, unit } = setup("Brutalizer");
    const before = mightOf(game, unit);
    equip(game, gearOf(game, "Brutalizer"), unit, pay(game));
    expect(game.state.cards[unit]!.attachments).toHaveLength(1);
    expect(mightOf(game, unit)).toBe(before + PRINTED_BONUS + 2);
  });

  it("does not boost a unit it was not attached to", () => {
    const { game, unit, other } = setup("Brutalizer");
    const before = mightOf(game, other);
    equip(game, gearOf(game, "Brutalizer"), unit, pay(game));
    expect(mightOf(game, other)).toBe(before);
  });

  it("loses the bonus on a later turn while still attached", () => {
    const { game, unit } = setup("Brutalizer");
    const before = mightOf(game, unit);
    equip(game, gearOf(game, "Brutalizer"), unit, pay(game));
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    game.apply({ type: "endTurn", seat: "p2" });
    settle(game);
    resolveAll(game);
    expect(game.state.cards[unit]!.attachments).toHaveLength(1);
    expect(mightOf(game, unit)).toBe(before + PRINTED_BONUS);
  });

  it("tracks the turn per attachment: moving it to another unit restarts the bonus", () => {
    const { game, unit, other } = setup("Brutalizer");
    const gear = gearOf(game, "Brutalizer");
    equip(game, gear, unit, pay(game));
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    game.apply({ type: "endTurn", seat: "p2" });
    settle(game);
    resolveAll(game);
    // Equip is inactive while attached (135.4): detach, then equip to the other unit.
    game.edit((draft) => {
      delete draft.cards[gear]!.attachedTo;
      delete draft.cards[gear]!.attachedTurn;
      draft.cards[unit]!.attachments = [];
    });
    const before = mightOf(game, other);
    equip(game, gear, other, pay(game));
    expect(game.state.cards[gear]!.attachedTo).toBe(other);
    expect(mightOf(game, other)).toBe(before + PRINTED_BONUS + 2);
  });

  it("drops the bonus when detached", () => {
    const { game, unit } = setup("Brutalizer");
    const before = mightOf(game, unit);
    const gear = gearOf(game, "Brutalizer");
    equip(game, gear, unit, pay(game));
    game.edit((draft) => {
      delete draft.cards[gear]!.attachedTo;
      delete draft.cards[gear]!.attachedTurn;
      draft.cards[unit]!.attachments = [];
    });
    expect(mightOf(game, unit)).toBe(before);
  });
});

describe("#726 Skyfall of Areion: my hold effects are also conquer effects, and vice versa", () => {
  const pay = (game: Game) => () => {
    game.edit((draft) => {
      draft.runePools.p1.energy = 1;
      draft.runePools.p1.power.fury = 1;
    });
  };

  it("a conquer effect also triggers on a hold", () => {
    const { game, unit } = setup("Skyfall of Areion", "Warmog's Armor");
    equip(game, gearOf(game, "Warmog's Armor"), unit, () =>
      game.edit((draft) => {
        draft.runePools.p1.power.body = 1;
      }),
    );
    equip(game, gearOf(game, "Skyfall of Areion"), unit, pay(game));
    const before = mightOf(game, unit);
    holdTurn(game, unit);
    expect(mightOf(game, unit)).toBe(before + 1);
  });

  it("a hold effect also triggers on a conquer", () => {
    const { game, unit } = setup("Skyfall of Areion", "Trinity Force");
    equip(game, gearOf(game, "Trinity Force"), unit, () =>
      game.edit((draft) => {
        draft.runePools.p1.power.body = 1;
        draft.runePools.p1.power.order = 1;
        draft.runePools.p1.energy = 3;
      }),
    );
    equip(game, gearOf(game, "Skyfall of Areion"), unit, pay(game));
    const points = game.state.players.p1.points;
    conquerWith(game, [unit]);
    resolveAll(game);
    expect(game.state.players.p1.points).toBe(points + 2);
  });

  it("without Skyfall a conquer effect does not trigger on a hold", () => {
    const { game, unit } = setup("Warmog's Armor");
    equip(game, gearOf(game, "Warmog's Armor"), unit, () =>
      game.edit((draft) => {
        draft.runePools.p1.power.body = 1;
      }),
    );
    const before = mightOf(game, unit);
    holdTurn(game, unit);
    expect(mightOf(game, unit)).toBe(before);
  });

  it("does not affect other units", () => {
    const { game, unit, other } = setup("Skyfall of Areion", "Warmog's Armor");
    equip(game, gearOf(game, "Warmog's Armor"), other, () =>
      game.edit((draft) => {
        draft.runePools.p1.power.body = 1;
      }),
    );
    equip(game, gearOf(game, "Skyfall of Areion"), unit, pay(game));
    const before = mightOf(game, other);
    holdTurn(game, other);
    expect(mightOf(game, other)).toBe(before);
  });
});
