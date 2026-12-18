import { describe, expect, it } from "vitest";
import {
  DEFAULT_RULES,
  getMight,
  hashState,
  projectState,
  type CardInstanceId,
} from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, free, makeGame, namedIn, settle, type Game } from "./helpers";

const aphelios = free("Aphelios - Exalted");
const gage = free("Sterak's Gage");
const sergeant = free("Vanguard Sergeant");
const rune = def("Calm Rune");
const defs = defsOf(aphelios, gage, sergeant, rune);
const providers = DEFAULT_RULES.effectProviders;

const mightOf = (game: Game, id: CardInstanceId) => getMight(game.state, game.defs, id, providers);

interface DriveOptions {
  readonly mode?: (options: readonly string[]) => string;
  readonly objects?: (options: readonly CardInstanceId[]) => readonly CardInstanceId[];
}

interface DriveResult {
  readonly modes: readonly (readonly string[])[];
  readonly objects: readonly (readonly CardInstanceId[])[];
}

/** Answers decisions and passes Priority until the chain is empty. */
function drive(game: Game, options: DriveOptions = {}): DriveResult {
  const modes: (readonly string[])[] = [];
  const objects: (readonly CardInstanceId[])[] = [];
  for (let guard = 0; guard < 80; guard++) {
    const decision = game.state.pendingDecision;
    if (decision !== null) {
      if (decision.kind === "chooseMode") {
        const available = decision.options as readonly string[];
        modes.push([...available]);
        const choice = options.mode ? options.mode(available) : available[0]!;
        game.decide([choice]);
      } else if (decision.kind === "chooseObjects") {
        const available = decision.options as readonly CardInstanceId[];
        objects.push([...available]);
        game.decide([...(options.objects ? options.objects(available) : available)]);
      } else if (decision.kind === "yesNo") {
        game.decide(true);
      } else {
        throw new Error(`Unexpected decision ${decision.kind}`);
      }
      continue;
    }
    if (game.state.chain.items.length > 0) {
      game.passBoth();
      continue;
    }
    return { modes, objects };
  }
  throw new Error("The chain did not settle");
}

function equip(
  game: Game,
  gearId: CardInstanceId,
  target: CardInstanceId,
  options: DriveOptions = {},
): DriveResult {
  game.edit((draft) => {
    draft.runePools.p1.power.calm += 1;
  });
  game.apply({ type: "activateAbility", seat: "p1", sourceId: gearId, abilityId: "kw:equip:0" });
  let first = true;
  return drive(game, {
    ...options,
    objects: (available) => {
      if (first) {
        first = false;
        expect(available).toContain(target);
        return [target];
      }
      return options.objects ? options.objects(available) : [...available];
    },
  });
}

function endTurn(game: Game) {
  game.apply({ type: "endTurn", seat: game.state.turn.turnPlayer });
  settle(game);
  while (game.state.turn.phase !== "main") {
    const decision = game.state.pendingDecision;
    if (decision !== null) game.decide(decision.kind === "yesNo" ? true : []);
    else if (game.state.chain.items.length > 0) game.passBoth();
    else break;
  }
  drive(game);
}

describe("Aphelios - Exalted: When you attach an Equipment to me, choose one that hasn't been chosen this turn.", () => {
  it("is registered with the attached trigger and mutually exclusive modes", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Aphelios - Exalted")).toBe(true);
    expect(CARD_SCRIPTS["Aphelios - Exalted"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: {
        event: "attached",
        filter: { self: true },
        attachFilter: { tags: ["Equipment"] },
      },
      effect: { kind: "chooseMode", count: 1, excludeChosenThisTurn: true },
    });
  });

  it("on Equip, readies 2 runes, then channels 1 exhausted rune, then buffs a friendly unit", () => {
    const game = makeGame(
      {
        p1: {
          base: [aphelios.id, sergeant.id, gage.id, gage.id, gage.id, gage.id],
          exhaustedRunes: [rune.id, rune.id],
          runeDeck: [rune.id],
        },
        p2: { base: [sergeant.id] },
      },
      defs,
    );
    const [me] = namedIn(game, "p1", "base", aphelios.id);
    const [ally] = namedIn(game, "p1", "base", sergeant.id);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    const gears = namedIn(game, "p1", "base", gage.id);
    const exhausted = namedIn(game, "p1", "base", rune.id).filter(
      (id) => game.state.cards[id]!.exhausted,
    );
    expect(exhausted).toHaveLength(2);

    // First attach: ready 2 runes.
    const first = equip(game, gears[0]!, me!);
    expect(first.modes[0]).toEqual(["0", "1", "2"]);
    expect(game.state.cards[exhausted[0]!]!.exhausted).toBe(false);
    expect(game.state.cards[exhausted[1]!]!.exhausted).toBe(false);

    // Second attach: mode 0 is no longer offered; channel 1 exhausted rune.
    const second = equip(game, gears[1]!, me!, { mode: (options) => options[0]! });
    expect(second.modes[0]).toEqual(["1", "2"]);
    const channeled = namedIn(game, "p1", "base", rune.id).filter(
      (id) => game.state.cards[id]!.exhausted,
    );
    expect(channeled).toHaveLength(1);

    // Third attach: only mode 2 remains (chosen at once), buffs the chosen friendly unit.
    const third = equip(game, gears[2]!, me!, {
      objects: (available) => {
        expect(available).not.toContain(enemy);
        expect(available).toContain(me);
        expect(available).toContain(ally);
        return [ally!];
      },
    });
    expect(third.objects.some((options) => options.includes(enemy!))).toBe(false);
    expect(mightOf(game, ally!)).toBe(5);
    // Sterak's Gage has a printed +3 Might (#777): three attached = +9.
    expect(mightOf(game, me!)).toBe(4 + 3 * 3);
    expect(mightOf(game, enemy!)).toBe(4);

    // Fourth attach: every mode was chosen this turn, so the trigger does nothing.
    const fourth = equip(game, gears[3]!, me!);
    expect(fourth.modes).toHaveLength(0);
    expect(game.state.chain.items).toHaveLength(0);
  });

  it("Quick-Draw also triggers it and does not trigger when attaching to another unit", () => {
    const quick = makeGame(
      { p1: { base: [aphelios.id, gage.id], hand: [gage.id], runeDeck: [rune.id] } },
      defs,
    );
    const [me] = namedIn(quick, "p1", "base", aphelios.id);
    quick.play(gage.id);
    const quickResult = drive(quick);
    expect(quickResult.modes[0]).toEqual(["0", "1", "2"]);
    expect(quick.state.cards[me!]!.attachments).toHaveLength(1);

    const other = makeGame({ p1: { base: [aphelios.id, sergeant.id, gage.id] } }, defs);
    const [ally] = namedIn(other, "p1", "base", sergeant.id);
    const [gear] = namedIn(other, "p1", "base", gage.id);
    const result = equip(other, gear!, ally!);
    expect(result.modes).toHaveLength(0);
    expect(other.state.cards[ally!]!.attachments).toEqual([gear]);
    expect(mightOf(other, ally!)).toBe(4 + 3);
  });

  it("remembers the chosen modes only for the turn", () => {
    const game = makeGame(
      {
        p1: {
          base: [aphelios.id, gage.id, gage.id],
          exhaustedRunes: [rune.id, rune.id],
          runeDeck: [rune.id],
          mainDeck: Array<string>(8).fill(sergeant.id),
        },
        p2: { mainDeck: Array<string>(8).fill(sergeant.id) },
      },
      defs,
    );
    game.edit((draft) => {
      draft.victoryScore = 1_000_000;
    });
    const [me] = namedIn(game, "p1", "base", aphelios.id);
    const gears = namedIn(game, "p1", "base", gage.id);
    equip(game, gears[0]!, me!, { mode: () => "2", objects: () => [me!] });
    endTurn(game);
    endTurn(game);
    const next = equip(game, gears[1]!, me!, { mode: () => "0" });
    expect(next.modes[0]).toEqual(["0", "1", "2"]);
  });

  it("replays deterministically and keeps the opponent's view clean", () => {
    const run = () => {
      const game = makeGame(
        {
          p1: {
            base: [aphelios.id, sergeant.id, gage.id],
            hand: [sergeant.id],
            exhaustedRunes: [rune.id],
            runeDeck: [rune.id],
          },
        },
        defs,
      );
      const [me] = namedIn(game, "p1", "base", aphelios.id);
      const [gear] = namedIn(game, "p1", "base", gage.id);
      equip(game, gear!, me!);
      const opponent = projectState(game.state, "p2");
      const hidden = game.state.players.p1.hand[0]!;
      expect(opponent.cards[hidden]).toBeUndefined();
      const leaks = Object.keys(opponent.abilityUses).filter((key) => key.includes(`${me}:`));
      expect(leaks.every((key) => key.startsWith(`${me}:`))).toBe(true);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });

  it("does not trigger when an Equipment is attached to another unit", () => {
    const game = makeGame(
      { p1: { base: [aphelios.id] }, p2: { base: [sergeant.id, gage.id] } },
      defs,
    );
    const [gear] = namedIn(game, "p2", "base", gage.id);
    const [unit] = namedIn(game, "p2", "base", sergeant.id);
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
      draft.runePools.p2.power.calm = 1;
    });
    game.apply({ type: "activateAbility", seat: "p2", sourceId: gear!, abilityId: "kw:equip:0" });
    const result = drive(game);
    expect(result.modes).toHaveLength(0);
    expect(game.state.cards[gear!]!.attachedTo).toBe(unit);
    expect(mightOf(game, unit!)).toBe(4 + 3);
  });
});
