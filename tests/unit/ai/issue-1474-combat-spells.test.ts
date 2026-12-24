/**
 * #1474: o bot só joga mágica de combate quando ela muda o combate em andamento.
 *
 * As cenas são montadas com as cartas do catálogo e jogadas no motor: a unidade anda pelo
 * Standard Move e o bot decide no Combat Showdown.
 */
import { describe, expect, it } from "vitest";
import {
  botInput,
  botRng,
  createHeuristicBot,
  DEFAULT_HEURISTIC_WEIGHTS,
  heuristicBot,
} from "@/lib/sim/ai";
import { LEVEL_NOISE } from "@/lib/sim/ai/levels";
import {
  bestCombatValue,
  combatValue,
  MAX_TARGET_EVALUATIONS,
  mightSpell,
  type CombatField,
} from "@/lib/sim/ai/combat-spells";
import {
  DEFAULT_RULES,
  legalIntents,
  type CardDefinition,
  type CardInstanceId,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import { def, defsOf, makeGame, toBattlefield } from "../scripts/lot-308/helpers";

type Game = ReturnType<typeof makeGame>;
type SeatSetup = Parameters<typeof makeGame>[0]["p1"];

const card = {
  phantom: def("Playful Phantom"), // 5 Might
  skulker: def("Shipyard Skulker"), // 3 Might, 3 de Energy
  rookie: def("Pit Rookie"), // 2 Might
  poro: def("Daring Poro"),
  rune: def("Body Rune"),
  calm: def("Calm Rune"),
  order: def("Order Rune"),
  discipline: def("Discipline"),
  enGarde: def("En Garde"),
  punch: def("Punch First"),
  backOff: def("Back Off"),
  cleave: def("Cleave"),
  stupefy: def("Stupefy"),
  deathgrip: def("Deathgrip"),
  preparations: def("Battle Preparations"),
  dance: def("Defiant Dance"),
  call: def("Call to Glory"),
  block: def("Block"), // [Shield 3] e [Tank]
};

interface Scene {
  /** As unidades da p1 que andam para o campo (atacantes). */
  readonly attackers?: readonly CardDefinition[];
  /** As unidades da p2 no campo (defensoras). */
  readonly defenders?: readonly CardDefinition[];
  readonly hand?: readonly CardDefinition[];
  /** Outras unidades da p1, na Base. */
  readonly base?: readonly CardDefinition[];
  readonly runes?: number;
  /** A p2 ganha a mão e as runas dela (o bot defende). */
  readonly enemyHand?: readonly CardDefinition[];
}

function game(scene: Scene): Game {
  const defs = defsOf(
    ...Object.values(card),
    ...(scene.hand ?? []),
    ...(scene.defenders ?? []),
    ...(scene.attackers ?? []),
  );
  // Calm para o custo [C] da Defiant Dance, Body para o do Punch First.
  const runes = (count: number) =>
    [card.calm.id, card.order.id, ...Array<string>(count).fill(card.rune.id)].slice(0, count);
  const p1: SeatSetup = {
    hand: (scene.hand ?? []).map((c) => c.id),
    base: [...(scene.attackers ?? []), ...(scene.base ?? [])].map((c) => c.id),
    runes: runes(scene.runes ?? 6),
    mainDeck: [card.rookie.id, card.rookie.id],
  };
  const p2: SeatSetup = {
    base: (scene.defenders ?? []).map((c) => c.id),
    hand: (scene.enemyHand ?? []).map((c) => c.id),
    runes: runes(6),
  };
  return makeGame({ p1, p2 }, defs);
}

/** Põe as defensoras no campo 0 e anda com as atacantes: abre o combate, com Focus na p1. */
function combat(scene: Scene): Game {
  const g = game(scene);
  const attackers = g.state.players.p1.base.slice(0, scene.attackers?.length ?? 0);
  for (const id of [...g.state.players.p2.base]) {
    if (g.defs[g.state.cards[id]!.defId]?.type === "unit") toBattlefield(g, id, 0);
  }
  g.apply({
    type: "standardMove",
    seat: "p1",
    unitIds: attackers,
    destination: { kind: "battlefield", id: g.state.battlefields[0]!.card },
  });
  if (g.state.pendingDecision?.kind === "chooseBattlefield") {
    g.decide(g.state.battlefields[0]!.card);
  }
  expect(g.state.showdown?.combat?.step).toBe("showdown");
  return g;
}

function legal(g: Game, seat: Seat): IntentInput[] {
  return legalIntents(g.state, seat, g.defs, DEFAULT_RULES, { trusted: true });
}

function ask(g: Game, seat: Seat = "p1", bot = heuristicBot, seed = 1): IntentInput {
  const input = botInput(g.state, seat, g.defs, {
    rng: botRng(seed, seat, g.state.seq),
    rules: DEFAULT_RULES,
    legal: legal(g, seat),
  });
  return bot.choose(input);
}

const nameOf = (g: Game, id: string) => g.defs[g.state.cards[id as CardInstanceId]!.defId]!.name;

/** O nome da carta que o bot joga agora, ou null. */
function plays(g: Game, seat: Seat = "p1"): string | null {
  const chosen = ask(g, seat);
  return chosen.type === "playCard" ? nameOf(g, chosen.cardId) : null;
}

/** Joga a mágica que o bot escolheu, com os alvos dele, e devolve o alvo de cada escolha. */
function cast(g: Game, expected: CardDefinition): Record<string, string[]> {
  const chosen = ask(g);
  expect(chosen.type === "playCard" && nameOf(g, chosen.cardId)).toBe(expected.name);
  g.apply(chosen);
  for (let step = 0; step < 4 && g.state.pendingDecision?.kind === "chooseObjects"; step += 1) {
    g.apply(ask(g));
  }
  const targets = g.state.chain.items.at(-1)?.frame?.targets ?? {};
  return Object.fromEntries(
    Object.entries(targets).map(([bind, ids]) => [
      bind,
      ids.map((id) => `${nameOf(g, id)}@${g.state.cards[id]!.controller}`),
    ]),
  );
}

/** A jogada da carta é legal (o bot escolhe não fazê-la). */
function canPlay(g: Game, played: CardDefinition): boolean {
  return legal(g, "p1").some(
    (intent) => intent.type === "playCard" && nameOf(g, intent.cardId) === played.name,
  );
}

describe("#1474: muda o combate, joga", () => {
  it("saves its own unit: a 2 attacks a 3 and the +2 keeps it alive and kills", () => {
    const g = combat({ attackers: [card.rookie], defenders: [card.skulker], hand: [card.punch] });
    expect(cast(g, card.punch).unit).toEqual(["Pit Rookie@p1"]);
  });

  it("changes who keeps the battlefield with En Garde alone against an equal unit", () => {
    const g = combat({ attackers: [card.rookie], defenders: [card.rookie], hand: [card.enGarde] });
    expect(cast(g, card.enGarde).unit).toEqual(["Pit Rookie@p1"]);
  });

  it("stuns the defender that would kill the attacker", () => {
    const g = combat({
      attackers: [card.skulker],
      defenders: [card.skulker],
      hand: [card.backOff],
    });
    expect(cast(g, card.backOff).unit).toEqual(["Shipyard Skulker@p2"]);
  });

  it("gives Assault to the attacker", () => {
    const g = combat({ attackers: [card.rookie], defenders: [card.skulker], hand: [card.cleave] });
    expect(cast(g, card.cleave).unit).toEqual(["Pit Rookie@p1"]);
  });

  it("shrinks the enemy so the attacker wins", () => {
    const g = combat({ attackers: [card.rookie], defenders: [card.rookie], hand: [card.stupefy] });
    expect(cast(g, card.stupefy).unit).toEqual(["Pit Rookie@p2"]);
  });

  it("splits Defiant Dance: the bonus on its own unit, the penalty on the enemy", () => {
    const g = combat({ attackers: [card.skulker], defenders: [card.skulker], hand: [card.dance] });
    expect(cast(g, card.dance)).toEqual({
      boosted: ["Shipyard Skulker@p1"],
      weakened: ["Shipyard Skulker@p2"],
    });
  });

  it("gives Deathgrip's Might to the unit in combat and kills the one outside", () => {
    const g = combat({
      attackers: [card.rookie],
      defenders: [card.skulker],
      base: [card.poro],
      hand: [card.deathgrip],
    });
    expect(cast(g, card.deathgrip)).toEqual({
      killed: ["Daring Poro@p1"],
      other: ["Pit Rookie@p1"],
    });
  });
});

describe("#1474: [Tank] também muda o combate", () => {
  it("uses Block so the smaller attacker takes the damage in place of the bigger one", () => {
    const g = combat({
      attackers: [card.skulker, card.phantom],
      defenders: [card.phantom],
      hand: [card.block],
    });
    expect(cast(g, card.block).unit).toEqual(["Shipyard Skulker@p1"]);
  });
});

describe("#1474: não muda o combate, segura", () => {
  it("does not buff a unit that already wins", () => {
    const g = combat({ attackers: [card.phantom], defenders: [card.rookie], hand: [card.punch] });
    expect(canPlay(g, card.punch)).toBe(true);
    expect(plays(g)).toBeNull();
  });

  it("does not kill a bigger unit outside the Combat to save a smaller one", () => {
    const g = combat({
      attackers: [card.phantom, card.rookie],
      defenders: [card.skulker],
      base: [card.phantom],
      hand: [card.deathgrip],
    });
    expect(canPlay(g, card.deathgrip)).toBe(true);
    expect(plays(g)).toBeNull();
  });

  it("does not spend a bonus that still loses", () => {
    const g = combat({ attackers: [card.rookie], defenders: [card.phantom], hand: [card.enGarde] });
    expect(canPlay(g, card.enGarde)).toBe(true);
    expect(plays(g)).toBeNull();
  });

  it("does not draw with Discipline in a combat it does not change", () => {
    const g = combat({
      attackers: [card.rookie],
      defenders: [card.phantom],
      hand: [card.discipline],
    });
    expect(canPlay(g, card.discipline)).toBe(true);
    expect(plays(g)).toBeNull();
  });

  it("does not do it even with the noise of the levels", () => {
    const g = combat({ attackers: [card.phantom], defenders: [card.rookie], hand: [card.punch] });
    const noisy = createHeuristicBot(DEFAULT_HEURISTIC_WEIGHTS, { noise: LEVEL_NOISE.facil });
    for (let seed = 1; seed <= 40; seed += 1) {
      expect(ask(g, "p1", noisy, seed).type).not.toBe("playCard");
    }
  });

  it("counts its own spell already on the Chain: one bonus is enough", () => {
    const g = combat({
      attackers: [card.rookie],
      defenders: [card.skulker],
      hand: [card.call, card.call],
    });
    g.apply(ask(g));
    g.apply(ask(g));
    expect(g.state.chain.items).toHaveLength(1);
    expect(plays(g)).toBeNull();
  });

  it("does not crash when the unit a pending spell copies Might from is gone", () => {
    const g = combat({
      attackers: [card.rookie],
      defenders: [card.skulker],
      base: [card.poro],
      hand: [card.deathgrip, card.call],
    });
    g.apply(
      legal(g, "p1").find(
        (intent) => intent.type === "playCard" && nameOf(g, intent.cardId) === "Deathgrip",
      )!,
    );
    for (let step = 0; step < 4 && g.state.pendingDecision?.kind === "chooseObjects"; step += 1) {
      g.apply(ask(g));
    }
    // Um token que deixou de existir: a view mostra o alvo como "?".
    g.edit((draft) => {
      const targets = draft.chain.items[0]!.frame!.targets;
      expect(Object.keys(targets)).toContain("killed");
      targets.killed = ["c999" as CardInstanceId];
    });
    expect(canPlay(g, card.call)).toBe(true);
    expect(() => ask(g)).not.toThrow();
  });
});

describe("#1474: fora de combate", () => {
  it.each([
    card.enGarde,
    card.punch,
    card.cleave,
    card.deathgrip,
    card.preparations,
    card.dance,
    card.block,
  ])("holds $name", (spell) => {
    const g = game({
      base: [card.poro, card.rookie],
      defenders: [card.skulker],
      hand: [spell],
    });
    expect(canPlay(g, spell)).toBe(true);
    expect(plays(g)).toBeNull();
  });

  it.each([card.discipline, card.stupefy])("plays $name for the card it draws", (spell) => {
    const g = game({ base: [card.poro], defenders: [card.skulker], hand: [spell] });
    // Virada, a unidade não anda: sobram a mágica e o fim do turno.
    g.edit((draft) => {
      draft.cards[draft.players.p1.base[0]!]!.exhausted = true;
    });
    expect(plays(g)).toBe(spell.name);
  });
});

describe("#1474: carta que pode ser escondida", () => {
  it("does not cast Block face up outside a Combat, even with the noise of the levels", () => {
    const g = game({ base: [card.poro], hand: [card.block] });
    toBattlefield(g, g.state.players.p1.base[0]!, 0);
    // Com o campo controlado, o Block pode ser escondido nele.
    g.edit((draft) => {
      draft.battlefields[0]!.controller = "p1";
    });
    expect(legal(g, "p1").some((intent) => intent.type === "hide")).toBe(true);
    expect(canPlay(g, card.block)).toBe(true);
    const noisy = createHeuristicBot(DEFAULT_HEURISTIC_WEIGHTS, { noise: LEVEL_NOISE.facil });
    for (let seed = 1; seed <= 60; seed += 1) {
      expect(ask(g, "p1", noisy, seed).type).not.toBe("playCard");
    }
  });
});

describe("#1474: energia da unidade", () => {
  it("does not draw with the energy a unit in hand needs this turn", () => {
    const g = game({
      base: [card.poro],
      hand: [card.discipline, card.skulker],
      runes: card.skulker.energyCost + 1,
    });
    expect(plays(g)).toBe(card.skulker.name);
  });

  it("does not save a unit with the energy a unit in hand needs this turn", () => {
    const g = combat({
      attackers: [card.rookie],
      defenders: [card.skulker],
      hand: [card.call, card.skulker],
      runes: card.skulker.energyCost,
    });
    expect(canPlay(g, card.call)).toBe(true);
    expect(plays(g)).toBeNull();
  });

  it("saves it when there is energy for both", () => {
    const g = combat({
      attackers: [card.rookie],
      defenders: [card.skulker],
      hand: [card.call, card.skulker],
      runes: card.skulker.energyCost + card.call.energyCost,
    });
    expect(plays(g)).toBe(card.call.name);
  });
});

describe("#1474: mesa cheia", () => {
  const WEIGHTS = { trade: 1, capture: 10, keep: 5, lose: 5 };
  // O efeito vem do script, que só as definições da partida montada têm.
  const dance = () => mightSpell(game({ hand: [card.dance] }).defs[card.dance.id])!;
  type Fighter = CombatField["fighters"] extends ReadonlyMap<CardInstanceId, infer F> ? F : never;

  /** 20 atacantes e 20 defensoras; `might(i)` decide quantas são diferentes. */
  function crowd(might: (index: number) => number) {
    const fighters = new Map<CardInstanceId, Fighter>();
    const ids = (role: "attacker" | "defender") =>
      Array.from({ length: 20 }, (_, index) => {
        const id = `${role}-${index}` as CardInstanceId;
        fighters.set(id, {
          id,
          friendly: role === "attacker",
          role,
          worth: might(index) + 1,
          might: might(index),
          damage: 0,
          stunned: false,
          dead: false,
          order: 0,
        });
        return id;
      });
    const field: CombatField = {
      field: "field" as CardInstanceId,
      controller: "p2",
      fighters,
      lost: 0,
    };
    const candidates = new Map([
      ["boosted", ids("attacker")],
      ["weakened", ids("defender")],
    ]);
    return { field, candidates };
  }

  function search(might: (index: number) => number) {
    const { field, candidates } = crowd(might);
    let evaluations = 0;
    const value = bestCombatValue(
      dance(),
      field,
      candidates,
      new Map(),
      (after) => {
        evaluations += 1;
        return combatValue(after, "p1", WEIGHTS);
      },
      () => 0,
    );
    return { value, evaluations };
  }

  it("caps the target combinations of a two-target spell at 20 units a side", () => {
    const { value, evaluations } = search((index) => index + 1);
    expect(evaluations).toBe(MAX_TARGET_EVALUATIONS);
    expect(Number.isFinite(value)).toBe(true);
  });

  it("evaluates identical units once", () => {
    expect(search(() => 2).evaluations).toBe(1);
  });

  it("assigns damage to 20 units a side without trying every subset", () => {
    const { field } = crowd((index) => index + 1);
    // Os dois lados causam o total da própria soma: morrem todas e o campo fica vazio.
    expect(combatValue(field, "p1", WEIGHTS)).toBe(0);
    // Uma atacante a menos no dano: a defensora de 1 sobrevive e o campo fica com o oponente.
    const weaker = new Map(field.fighters);
    const first = weaker.get("attacker-0" as CardInstanceId)!;
    weaker.set(first.id, { ...first, stunned: true });
    expect(combatValue({ ...field, fighters: weaker }, "p1", WEIGHTS)).toBe(-2 - WEIGHTS.lose);
  });
});
