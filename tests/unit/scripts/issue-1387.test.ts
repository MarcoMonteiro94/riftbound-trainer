/**
 * #1387, CR 811.1.d: a card played from face down only reaches the battlefield
 * where it was hidden (destination, targets, play-effect targets, units it
 * creates), unless its own text makes that impossible.
 */
import { describe, expect, it } from "vitest";
import catalog from "@/lib/sim/cards/data/catalog.json";
import { locateCard, legalIntents, type CardInstanceId, type Seat } from "@/lib/sim/engine";
import {
  cast,
  defsOf,
  dummy,
  free,
  hideCard,
  makeGame,
  namedIn,
  placeAt,
  playOut,
  setPool,
  type Game,
} from "./lot-344/helpers";

const ally = dummy("ally", 3);
const enemy = dummy("enemy", 5);
const defsFor = (...names: string[]) => defsOf(...names.map(free), ally, enemy);

interface Stage {
  readonly game: Game;
  readonly facedown: CardInstanceId;
  /** Battlefield 0, where the card is hidden. */
  readonly here: CardInstanceId;
  readonly allyHere: CardInstanceId[];
  readonly enemyHere: CardInstanceId[];
  readonly allyAway: CardInstanceId;
  readonly enemyAway: CardInstanceId[];
  readonly allyBase: CardInstanceId;
}

/** p1 hides `name` at battlefield 0; units at both battlefields and at the bases. */
function stage(name: string, { allies = 1, enemies = 1 } = {}): Stage {
  const game = makeGame(
    {
      p1: {
        hand: [free(name).id],
        base: [...Array(allies + 2).fill(ally.id)],
      },
      p2: { base: [...Array(enemies + 2).fill(enemy.id)] },
    },
    defsFor(name),
  );
  const mine = namedIn(game, "p1", "base", ally.id);
  const theirs = namedIn(game, "p2", "base", enemy.id);
  const allyHere = mine.slice(0, allies);
  const [allyAway, allyBase] = mine.slice(allies);
  const enemyHere = theirs.slice(0, enemies);
  const enemyAway = theirs.slice(enemies);
  placeAt(game, 1, "p2", [allyAway!, ...enemyAway]);
  placeAt(game, 0, "p1", [...allyHere, ...enemyHere]);
  const facedown = hideCard(game, "p1", game.state.players.p1.hand[0]!);
  setPool(game, 10, { chaos: 3, order: 3, calm: 3, mind: 3, fury: 3 });
  return {
    game,
    facedown,
    here: game.state.battlefields[0]!.card,
    allyHere,
    enemyHere,
    allyAway: allyAway!,
    enemyAway,
    allyBase: allyBase!,
  };
}

const offers = (game: Game, id: CardInstanceId, seat: Seat = "p1") =>
  legalIntents(game.state, seat, game.defs).filter(
    (intent) => intent.type === "playCard" && intent.cardId === id,
  );

const whereOf = (game: Game, id: CardInstanceId) => {
  const where = locateCard(game.state, id);
  if (where?.zone === "base") return "base";
  return where?.zone === "battlefield" ? where.battlefield : null;
};

function play(s: Stage) {
  const [offer] = offers(s.game, s.facedown);
  s.game.apply(offer!);
}

/** Records the options of every object choice while playing out. */
function drain(game: Game, pick?: (o: readonly CardInstanceId[]) => readonly CardInstanceId[]) {
  const seen: CardInstanceId[][] = [];
  playOut(game, {
    yesNo: () => true,
    pick: (options) => {
      seen.push([...options]);
      return pick ? pick(options) : [options[0]!];
    },
  });
  return seen;
}

describe("811.1.d.1: a hidden permanent is played to that battlefield", () => {
  it.each(["Kennen - Keeper of Balance", "Tideturner", "Bedeviling Stranger", "Edge of Night"])(
    "%s is only offered to the battlefield it was hidden at",
    (name) => {
      const s = stage(name);
      expect(offers(s.game, s.facedown).map((o) => o.type === "playCard" && o.location)).toEqual([
        { kind: "battlefield", id: s.here },
      ]);
      expect(() =>
        s.game.apply({
          type: "playCard",
          seat: "p1",
          cardId: s.facedown,
          location: { kind: "base", seat: "p1" },
        }),
      ).toThrow();
    },
  );

  it("Edge of Night enters there and attaches to a unit you control there", () => {
    const s = stage("Edge of Night", { allies: 2 });
    play(s);
    const seen = drain(s.game);
    expect(seen).toEqual([s.allyHere]);
    const gear = namedIn(s.game, "p1", "base", free("Edge of Night").id);
    expect(gear).toEqual([]);
    const attached = s.game.state.battlefields[0]!.gear;
    expect(attached).toHaveLength(1);
    expect(s.game.state.cards[attached[0]!]!.attachedTo).toBe(s.allyHere[0]);
  });
});

describe("811.1.d.2: a hidden spell chooses only there", () => {
  it("Hidden Blade cannot target the other battlefield", () => {
    const s = stage("Hidden Blade");
    play(s);
    expect(drain(s.game)).toEqual([[...s.allyHere, ...s.enemyHere]]);
  });

  it("Switcheroo needs two units there: with one it cannot be played", () => {
    const s = stage("Switcheroo", { allies: 1, enemies: 0 });
    expect(offers(s.game, s.facedown)).toEqual([]);
  });

  it("Switcheroo swaps only units there", () => {
    const s = stage("Switcheroo", { allies: 2, enemies: 1 });
    play(s);
    const seen = drain(s.game, (o) => o.slice(0, 2));
    expect(seen).toEqual([[...s.allyHere, ...s.enemyHere]]);
  });
});

describe("811.1.d.3: a play effect chooses only there", () => {
  it("Kennen stuns only a unit there", () => {
    const s = stage("Kennen - Keeper of Balance");
    play(s);
    const [options] = drain(s.game);
    for (const id of options!) expect(whereOf(s.game, id)).toBe(0);
    expect(options).toContain(s.enemyHere[0]);
  });

  it("Tideturner's text excludes units there, so its choice is free", () => {
    const s = stage("Tideturner", { allies: 2 });
    play(s);
    const [options] = drain(s.game);
    expect(new Set(options)).toEqual(new Set([s.allyAway, s.allyBase]));
  });

  it("Bedeviling Stranger chooses only that battlefield", () => {
    const s = stage("Bedeviling Stranger", { allies: 2, enemies: 2 });
    play(s);
    const seen = drain(s.game);
    // O battlefield é escolhido sem pergunta (só há um); os inimigos são os dali.
    expect(seen.flat().filter((id) => s.enemyAway.includes(id))).toEqual([]);
    expect(seen.flat()).not.toContain(s.game.state.battlefields[1]!.card);
    expect(s.enemyHere.filter((id) => whereOf(s.game, id) !== 0)).toHaveLength(1);
  });

  it("a play effect whose unit left the board before it resolves mistargets (811.1.d.3.a)", () => {
    const s = stage("Bedeviling Stranger", { allies: 2, enemies: 2 });
    play(s);
    // #1388: o alvo é escolhido quando o gatilho entra na Chain, com a unidade no board.
    const decision = s.game.state.pendingDecision!;
    expect(decision.options).toEqual(s.enemyHere);
    s.game.apply({
      type: "decide",
      seat: "p1",
      decisionId: decision.id,
      answer: [s.enemyHere[0]!],
    });
    const stranger = s.game.state.battlefields[0]!.units.find(
      (id) => s.game.state.cards[id]!.defId === free("Bedeviling Stranger").id,
    )!;
    s.game.edit((draft) => {
      const bf = draft.battlefields[0]!;
      bf.units = bf.units.filter((id) => id !== stranger);
      draft.players.p1.trash.push(stranger);
    });
    // Ainda há 4 unidades ali: só a regra impede o retorno à mão.
    expect(drain(s.game)).toEqual([]);
    expect(s.enemyHere.map((id) => whereOf(s.game, id))).toEqual([0, 0]);
  });
});

describe("811.1.d.4: each target is treated on its own", () => {
  it("Smoke and Mirrors: the first unit there, the second anywhere else", () => {
    const s = stage("Smoke and Mirrors", { allies: 2 });
    play(s);
    const [first, second] = drain(s.game);
    expect(first).toEqual(s.allyHere);
    expect(new Set(second)).toEqual(new Set([s.allyAway, s.allyBase]));
  });
});

describe("811.1.d.5: a unit it creates is played there", () => {
  it.each(["Guards!", "Sprite Call"])("%s plays its token there", (name) => {
    const s = stage(name);
    const before = new Set(s.game.state.battlefields[0]!.units);
    play(s);
    drain(s.game);
    const created = s.game.state.battlefields[0]!.units.filter((id) => !before.has(id));
    expect(created).toHaveLength(1);
    expect(s.game.state.cards[created[0]!]!.token).toBe(true);
  });
});

describe("811.3: played for its cost from hand, none of this applies", () => {
  it("Hidden Blade from hand reaches the other battlefield", () => {
    const s = stage("Hidden Blade");
    const hand = makeGame(
      { p1: { hand: [free("Hidden Blade").id] }, p2: { base: [enemy.id, enemy.id] } },
      defsFor("Hidden Blade"),
    );
    const [a, b] = namedIn(hand, "p2", "base", enemy.id);
    placeAt(hand, 0, "p2", [a!]);
    placeAt(hand, 1, "p2", [b!]);
    hand.play(free("Hidden Blade").id);
    expect(drain(hand)).toEqual([[a, b]]);
    expect(s.facedown).toBeDefined();
  });

  it("Guards! from hand plays its token in the Base", () => {
    const game = makeGame({ p1: { hand: [free("Guards!").id] } }, defsFor("Guards!"));
    cast(game, free("Guards!").id, [false]);
    expect(game.state.players.p1.base).toHaveLength(1);
  });
});

/** Todas as cartas com Hidden impresso: nada fora do battlefield, salvo a exceção do texto. */
const HIDDEN_NAMES = catalog
  .filter(
    (card) => card.type !== "legend" && card.rulesText.some((line) => line.startsWith("[Hidden]")),
  )
  .map((card) => card.name);

/** Cartas cujo texto torna impossível escolher ali um dos alvos (811.1.d.2–4). */
const FREE_CHOICE = new Set([
  "Tideturner",
  "Smoke and Mirrors",
  "Evelynn - Entrancing",
  "Resonating Strike",
]);

describe("every Hidden card of the catalog, played from face down", () => {
  it("covers the catalog", () => expect(HIDDEN_NAMES.length).toBeGreaterThan(30));

  it.each(HIDDEN_NAMES)("%s offers nothing outside its battlefield", (name) => {
    const s = stage(name, { allies: 3, enemies: 3 });
    const before = new Set(Object.keys(s.game.state.cards));
    const destinations = offers(s.game, s.facedown);
    for (const offer of destinations) {
      if (offer.type === "playCard" && offer.location !== undefined) {
        expect(offer.location).toEqual({ kind: "battlefield", id: s.here });
      }
    }
    if (destinations.length === 0) return;
    s.game.apply(destinations[0]!);
    // Onde cada opção estava quando foi oferecida (a resolução pode movê-la).
    for (let guard = 0; guard < 120; guard += 1) {
      const decision = s.game.state.pendingDecision;
      if (decision === null) {
        if (s.game.state.chain.items.length === 0) break;
        s.game.passBoth();
        continue;
      }
      if (decision.kind === "chooseObjects" && !FREE_CHOICE.has(name)) {
        for (const id of decision.options as CardInstanceId[]) {
          const where = locateCard(s.game.state, id);
          expect(where?.zone, `${name} offers ${id}`).not.toBe("base");
          if (where?.zone === "battlefield" || where?.zone === "battlefieldCard") {
            expect(where.battlefield, `${name} offers ${id}`).toBe(0);
          }
        }
      }
      const answers = legalIntents(s.game.state, decision.seat, s.game.defs).filter(
        (intent) => intent.type === "decide",
      );
      s.game.apply(answers[answers.length - 1]!);
    }
    // O Tideturner sai para o local da unidade escolhida (o próprio texto).
    if (name === "Tideturner") return;
    for (const [id, card] of Object.entries(s.game.state.cards)) {
      if (before.has(id) || card.controller !== "p1") continue;
      const def = s.game.defs[card.defId];
      if (def?.type !== "unit") continue;
      const where = locateCard(s.game.state, id as CardInstanceId);
      if (where?.zone === "base") expect.fail(`${name} created a unit in the Base`);
      if (where?.zone === "battlefield") expect(where.battlefield).toBe(0);
    }
  });
});
