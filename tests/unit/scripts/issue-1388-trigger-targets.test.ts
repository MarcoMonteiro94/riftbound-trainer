import { describe, expect, it } from "vitest";
import { botInput, botRng, heuristicBot } from "@/lib/sim/ai";
import { TOKEN_DEFINITIONS } from "@/lib/sim/cards/tokens";
import { legalIntents, projectState, type CardDefinition } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  attack,
  defsOf,
  driveWith,
  dummy,
  free,
  makeGame,
  namedIn,
  optionsOf,
  placeAt,
  resolveAll,
  setPool,
  settle,
  spellDef,
  type Game,
} from "./lot-487/helpers";
import { makeGame553 } from "./lot-553/helpers";

/** A unit with [Deflect] (809). */
const warded = (id: string, might = 5): CardDefinition => ({
  ...dummy(id, might),
  keywords: [{ id: "deflect" }],
});

const tracker = free("Bilgewater Tracker");
const dragon = free("Elder Dragon");

const killSpell = spellDef("test-kill", "Test Kill");
const killScript = {
  name: "Test Kill",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "u" },
      { kind: "kill", target: { bound: "u" } },
    ],
  },
};

const power = (game: Game) =>
  Object.values(game.state.runePools.p1.power).reduce((sum, value) => sum + value, 0);

/** The Chain's trigger item and what it has chosen. */
const chosenOnChain = (game: Game) =>
  game.state.chain.items.flatMap((item) => Object.values(item.frame?.targets ?? {}).flat());

function trackerGame(enemies: readonly CardDefinition[], fury = 0) {
  const game = makeGame(
    { p1: { hand: [tracker.id] }, p2: { base: enemies.map((card) => card.id) } },
    defsOf(tracker, ...enemies),
  );
  setPool(game, 10, { fury });
  game.play(tracker.id);
  settle(game);
  return game;
}

describe("#1388: a trigger chooses its targets as it goes on the Chain (383.3, 403.2)", () => {
  it("asks before anyone has Priority and shows the choice on the Chain", () => {
    const a = dummy("plain-a", 5);
    const b = dummy("plain-b", 5);
    const game = trackerGame([a, b]);
    const [aId] = namedIn(game, "p2", "base", a.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect(game.state.chain.priority).toBeNull();
    expect(game.state.chain.items.at(-1)!.status).toBe("pending");
    game.decide([aId!]);
    expect(game.state.chain.items.at(-1)!.status).toBe("finalized");
    expect(chosenOnChain(game)).toEqual([aId]);
    // The opponent sees what was chosen before answering.
    expect(projectState(game.state, "p2").chain.items.at(-1)!.frame?.targets).toEqual({
      units: [aId],
    });
    expect(game.state.cards[aId!]!.damage).toBe(0);
  });

  it("charges Deflect when the trigger chooses the unit (809.1.c)", () => {
    const shield = warded("warded-pay");
    const game = trackerGame([shield], 1);
    const [id] = namedIn(game, "p2", "base", shield.id);
    game.decide([id!]);
    expect(game.state.pendingDecision).toMatchObject({
      kind: "yesNo",
      seat: "p1",
      params: { keyword: "deflect", cost: { energy: 0, power: ["A"] } },
    });
    game.decide(true);
    expect(power(game)).toBe(0);
    expect(chosenOnChain(game)).toEqual([id]);
    resolveAll(game);
    expect(game.state.cards[id!]!.damage).toBe(1);
  });

  it("declining the Deflect cost removes the ability (405.2)", () => {
    const shield = warded("warded-decline");
    const game = trackerGame([shield], 1);
    const [id] = namedIn(game, "p2", "base", shield.id);
    game.decide([id!]);
    game.decide(false);
    expect(game.state.chain.items).toHaveLength(0);
    expect(power(game)).toBe(1);
    expect(game.state.cards[id!]!.damage).toBe(0);
  });

  it("is paid by the heuristic bot, which would otherwise waste its choice", () => {
    const shield = warded("warded-bot");
    const game = trackerGame([shield], 1);
    const [id] = namedIn(game, "p2", "base", shield.id);
    game.decide([id!]);
    const input = botInput(game.state, "p1", game.defs, { rng: botRng(1, "p1", 0) });
    expect(heuristicBot.choose(input)).toMatchObject({ type: "decide", answer: true });
  });

  it("does not offer a Deflect unit that cannot be paid for", () => {
    const shield = warded("warded-broke");
    const plain = dummy("plain-broke", 5);
    const game = trackerGame([shield, plain]);
    const [plainId] = namedIn(game, "p2", "base", plain.id);
    const [shieldId] = namedIn(game, "p2", "base", shield.id);
    expect(optionsOf(game)).toContain(plainId);
    expect(optionsOf(game)).not.toContain(shieldId);
  });

  it("does not let two Deflect units be chosen with Power for only one", () => {
    const first = warded("warded-one");
    const second = warded("warded-two");
    const game = trackerGame([first, second], 1);
    const [a] = namedIn(game, "p2", "base", first.id);
    const [b] = namedIn(game, "p2", "base", second.id);
    expect(optionsOf(game)).toEqual(expect.arrayContaining([a, b]));
    const answers = legalIntents(game.state, "p1", game.defs).flatMap((intent) =>
      intent.type === "decide" ? [intent.answer] : [],
    );
    expect(answers).toContainEqual([a]);
    expect(answers.some((answer) => [a, b].every((id) => (answer as string[]).includes(id!)))).toBe(
      false,
    );
    expect(() => game.decide([a!, b!])).toThrow();
  });

  it("enters play and does not jam when there is nothing to choose", () => {
    const shield = warded("warded-only");
    const game = trackerGame([shield]);
    // Its own Tracker is the only other legal unit of "up to 2 units".
    const [self] = namedIn(game, "p1", "base", tracker.id);
    expect(self).toBeDefined();
    driveWith(game, () => []);
    expect(game.state.chain.items).toHaveLength(0);
    expect(game.state.pendingDecision).toBeNull();
  });

  it("ignores a target that left before it resolves, with no new choice", () => {
    const a = dummy("leaver", 2);
    const b = dummy("stayer", 5);
    const game = makeGame(
      {
        p1: { hand: [tracker.id] },
        p2: { base: [a.id, b.id], hand: [killSpell.id] },
      },
      defsOf(tracker, a, b, { ...killSpell, keywords: [{ id: "reaction" }] }),
      [killScript],
    );
    const [aId] = namedIn(game, "p2", "base", a.id);
    const [bId] = namedIn(game, "p2", "base", b.id);
    game.play(tracker.id);
    settle(game);
    game.decide([aId!]);
    game.apply({ type: "passPriority", seat: "p1" });
    const [spell] = namedIn(game, "p2", "hand", killSpell.id);
    game.apply({ type: "playCard", seat: "p2", cardId: spell! });
    game.decide([aId!]);
    resolveAll(game);
    expect(game.state.pendingDecision).toBeNull();
    expect(game.state.cards[bId!]!.damage).toBe(0);
  });

  it("Elder Dragon chooses every location first, then pays Deflect once per choice", () => {
    const base = warded("warded-base", 9);
    const field = warded("warded-field", 9);
    const game = makeGame(
      { p1: { hand: [dragon.id] }, p2: { base: [base.id, field.id] } },
      defsOf(dragon, base, field),
    );
    const [baseId] = namedIn(game, "p2", "base", base.id);
    const [fieldId] = namedIn(game, "p2", "base", field.id);
    placeAt(game, 0, "p2", [fieldId!]);
    setPool(game, 12, { fury: 1 });
    game.play(dragon.id);
    settle(game);
    expect(game.state.chain.priority).toBeNull();
    game.decide([baseId!]);
    // Power for one Deflect only: the second location offers nothing.
    expect(game.state.pendingDecision).toMatchObject({ params: { keyword: "deflect" } });
    game.decide(true);
    expect(chosenOnChain(game)).toEqual([baseId]);
    expect(power(game)).toBe(0);
  });

  it("Elder Dragon keeps both choices on the Chain when it can pay for both", () => {
    const base = warded("two-base", 9);
    const field = warded("two-field", 9);
    const game = makeGame(
      { p1: { hand: [dragon.id] }, p2: { base: [base.id, field.id] } },
      defsOf(dragon, base, field),
    );
    const [baseId] = namedIn(game, "p2", "base", base.id);
    const [fieldId] = namedIn(game, "p2", "base", field.id);
    placeAt(game, 0, "p2", [fieldId!]);
    setPool(game, 12, { fury: 2 });
    game.play(dragon.id);
    settle(game);
    game.decide([baseId!]);
    game.decide([fieldId!]);
    expect(game.state.pendingDecision).toMatchObject({
      params: { cost: { power: ["A", "A"] } },
    });
    game.decide(true);
    expect(chosenOnChain(game)).toEqual([baseId, fieldId]);
    expect(power(game)).toBe(0);
  });

  it("Akshan chooses the enemy gear before anyone has Priority", () => {
    const akshan = free("Akshan - Mischievous");
    const one: CardDefinition = { ...dummy("gear-one", 1), type: "gear", might: undefined };
    const two: CardDefinition = { ...one, id: "gear-two", name: "gear-two" };
    const game = makeGame(
      { p1: { hand: [akshan.id] }, p2: { base: [one.id, two.id] } },
      defsOf(akshan, one, two),
    );
    setPool(game, 10, { body: 2 });
    game.play(akshan.id);
    driveUntilTarget(game);
    expect(game.state.chain.priority).toBeNull();
    const [gear] = namedIn(game, "p2", "base", one.id);
    expect(optionsOf(game)).toContain(gear);
    game.decide([gear!]);
    expect(chosenOnChain(game)).toEqual([gear]);
  });

  it("Bedeviling Stranger chooses the battlefield and the enemy unit up front", () => {
    const stranger = free("Bedeviling Stranger");
    const shield = warded("bedeviling-warded");
    const game = makeGame(
      { p1: { hand: [stranger.id] }, p2: { base: [shield.id] } },
      defsOf(stranger, shield),
    );
    const [id] = namedIn(game, "p2", "base", shield.id);
    placeAt(game, 0, "p2", [id!]);
    setPool(game, 10, { fury: 1 });
    game.play(stranger.id);
    settle(game);
    const field = game.state.battlefields[0]!.card;
    game.decide([field]);
    expect(optionsOf(game)).toEqual([id]);
    game.decide([id!]);
    game.decide(true);
    expect(power(game)).toBe(0);
    expect(chosenOnChain(game)).toEqual([field, id]);
    // Only one unit there: nothing is returned, and nothing else is asked.
    resolveAll(game);
    expect(game.state.cards[id!]).toBeDefined();
    expect(game.state.pendingDecision).toBeNull();
  });

  it("Corrupted Dragon chooses the units when its attack trigger goes on the Chain", () => {
    const corrupted = free("Corrupted Dragon");
    const small = dummy("small-defender", 3);
    const game = makeGame(
      { p1: { base: [corrupted.id] }, p2: { base: [small.id] } },
      defsOf(corrupted, small),
    );
    const [attacker] = namedIn(game, "p1", "base", corrupted.id);
    const [defender] = namedIn(game, "p2", "base", small.id);
    placeAt(game, 0, "p2", [defender!]);
    attack(game, [attacker!]);
    driveUntilTarget(game);
    expect(game.state.chain.items.at(-1)!.status).toBe("pending");
    expect(optionsOf(game)).toContain(defender);
  });

  it("Piercing Light chooses both targets as it is played, and Deflect is charged", () => {
    const light = free("Piercing Light");
    const first = dummy("light-first", 6);
    const second = warded("light-second", 6);
    const game = makeGame(
      { p1: { hand: [light.id] }, p2: { base: [first.id, second.id] } },
      defsOf(light, first, second),
    );
    const [a] = namedIn(game, "p2", "base", first.id);
    const [b] = namedIn(game, "p2", "base", second.id);
    placeAt(game, 0, "p2", [a!]);
    setPool(game, 10, { fury: 1 });
    game.play(light.id);
    // [Repeat] is declined first.
    if (game.state.pendingDecision?.kind === "yesNo") game.decide(false);
    if (optionsOf(game).includes(a!) && !optionsOf(game).includes(b!)) game.decide([a!]);
    game.decide([b!]);
    expect(chosenOnChain(game)).toEqual([a, b]);
    expect(power(game)).toBe(0);
  });
});

describe("#1388: the other cards that chose their targets at resolution", () => {
  it("a Bomb's Deathknell chooses the enemy before anyone has Priority", () => {
    const enemy = warded("bomb-warded", 5);
    const kill = spellDef("bomb-kill", "Bomb Kill");
    const script = {
      name: "Bomb Kill",
      abilities: [],
      effect: { kind: "kill", target: { type: "gear" } },
    };
    const bomb = TOKEN_DEFINITIONS["token:Bomb"]!;
    const game = makeGame553(
      { p1: { hand: [kill.id], base: [bomb.id] }, p2: { base: [enemy.id] } },
      defsOf(kill, enemy, bomb),
      [script],
    );
    const [bombId] = namedIn(game, "p1", "base", bomb.id);
    const [enemyId] = namedIn(game, "p2", "base", enemy.id);
    placeAt(game, 0, "p2", [enemyId!]);
    game.edit((draft) => {
      draft.players.p1.base = draft.players.p1.base.filter((id) => id !== bombId);
      draft.battlefields[0]!.gear.push(bombId!);
    });
    setPool(game, 0, { fury: 1 });
    game.play(kill.id);
    settle(game);
    // One legal enemy: chosen without asking (355.10.d.2), and its Deflect is owed.
    expect(chosenOnChain(game)).toEqual([enemyId]);
    expect(game.state.chain.priority).toBeNull();
    expect(game.state.pendingDecision).toMatchObject({ params: { keyword: "deflect" } });
    game.decide(true);
    expect(power(game)).toBe(0);
  });

  it("Primordial Roar chooses the damaged unit as it is played", () => {
    const roar = free("Primordial Roar");
    const shown = dummy("roar-shown", 3);
    const victim = dummy("roar-victim", 6);
    const other = dummy("roar-other", 6);
    const game = makeGame(
      { p1: { hand: [roar.id], base: [shown.id] }, p2: { base: [victim.id, other.id] } },
      defsOf(roar, shown, victim, other),
    );
    const [victimId] = namedIn(game, "p2", "base", victim.id);
    const [shownId] = namedIn(game, "p1", "base", shown.id);
    game.play(roar.id);
    driveWith(game, (decision) => {
      if (decision.kind === "yesNo") return true;
      const options = decision.options as readonly string[];
      if (decision.params.target !== true) return [shownId!];
      expect(game.state.chain.items.filter((item) => item.status === "finalized")).toHaveLength(0);
      expect(options).toContain(victimId);
      return [victimId!];
    });
    expect(game.state.cards[victimId!]!.damage).toBe(3);
  });

  it("Strike Down chooses the Equipment to detach as it is played", () => {
    const strike = free("Strike Down");
    const machete = free("Hunter's Machete");
    const bearer = dummy("strike-bearer", 4);
    const enemy = dummy("strike-enemy", 9);
    const game = makeGame(
      {
        p1: { hand: [strike.id], base: [bearer.id, machete.id, machete.id] },
        p2: { base: [enemy.id] },
      },
      defsOf(strike, machete, bearer, enemy),
    );
    const [bearerId] = namedIn(game, "p1", "base", bearer.id);
    const gears = namedIn(game, "p1", "base", machete.id);
    for (const sourceId of gears) {
      setPool(game, 0, { body: 1 });
      game.apply({ type: "activateAbility", seat: "p1", sourceId, abilityId: "kw:equip:0" });
      if (game.state.pendingDecision !== null) game.decide([bearerId!]);
      resolveAll(game);
    }
    game.play(strike.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    expect([...optionsOf(game)].sort()).toEqual([...gears].sort());
    // The spell is not on the Chain yet: the Equipment is one of its targets.
    expect(game.state.chain.items).toHaveLength(0);
  });

  it("Twisted Fate's branch is a Reflexive Trigger that chooses as it goes on the Chain", () => {
    expect(JSON.stringify(CARD_SCRIPTS["Twisted Fate - Gambler"])).toContain('"kind":"doThis"');
    expect(JSON.stringify(CARD_SCRIPTS["Twisted Fate - Gambler"])).not.toContain("resolution");
  });
});

/** Passes nothing: answers optional yes/no and ordering until a target is asked. */
function driveUntilTarget(game: Game): void {
  for (let guard = 0; guard < 40; guard += 1) {
    const decision = game.state.pendingDecision;
    if (decision?.kind === "chooseObjects") return;
    if (decision?.kind === "yesNo") game.decide(true);
    else if (decision?.kind === "orderItems") game.decide([...(decision.options as string[])]);
    else if (game.state.showdown?.focus && game.state.chain.items.length === 0) {
      game.apply({ type: "passFocus", seat: game.state.showdown.focus });
    } else if (game.state.chain.items.length > 0) game.passBoth();
    else return;
  }
}
