import { describe, expect, it } from "vitest";
import { hashState, type CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  attack,
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  rejectionOf,
  settle,
  type Game,
} from "./helpers";

const thwonk = free("Thwonk!");
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const defs = defsOf(thwonk, sergeant, poro);

interface Answered {
  readonly modes: readonly (readonly string[])[];
  readonly objects: readonly (readonly CardInstanceId[])[];
}

function drive(
  game: Game,
  pick: (options: readonly CardInstanceId[]) => readonly CardInstanceId[],
  repeat = false,
): Answered {
  const modes: (readonly string[])[] = [];
  const objects: (readonly CardInstanceId[])[] = [];
  for (let guard = 0; guard < 80; guard++) {
    const decision = game.state.pendingDecision;
    if (decision !== null) {
      if (decision.kind === "chooseObjects") {
        const available = decision.options as readonly CardInstanceId[];
        objects.push([...available]);
        game.decide([...pick(available)]);
      } else if (decision.kind === "chooseMode") {
        const available = decision.options as readonly string[];
        modes.push([...available]);
        game.decide([available[0]!]);
      } else if (decision.kind === "yesNo") {
        game.decide(repeat);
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

function combat() {
  const game = makeGame(
    {
      p1: {
        hand: [thwonk.id],
        base: [sergeant.id, sergeant.id],
        mainDeck: Array<string>(6).fill(poro.id),
      },
      p2: { base: [sergeant.id, sergeant.id], mainDeck: Array<string>(6).fill(poro.id) },
    },
    defs,
  );
  const [attacker, otherAttacker] = namedIn(game, "p1", "base", sergeant.id);
  const [defender, away] = namedIn(game, "p2", "base", sergeant.id);
  placeAt(game, 0, "p2", [defender!]);
  attack(game, [attacker!, otherAttacker!]);
  settle(game);
  return {
    game,
    attacker: attacker!,
    otherAttacker: otherAttacker!,
    defender: defender!,
    away: away!,
  };
}

describe("Thwonk!: [Action]. [Repeat] [2]. Stun an attacking unit.", () => {
  it("is registered with Repeat [2] and an attacker-only filter", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Thwonk!")).toBe(true);
    expect(CARD_SCRIPTS["Thwonk!"]!.keywords).toEqual([{ id: "repeat", value: { energy: 2 } }]);
    expect(CARD_SCRIPTS["Thwonk!"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "choose", filter: { type: "unit", role: "attacker" }, count: { exact: 1 } },
        { kind: "stun" },
      ],
    });
  });

  it("stuns only an attacking unit, not the defender or a unit in a Base", () => {
    const { game, attacker, defender, away } = combat();
    game.edit((draft) => {
      draft.cards[attacker]!.stunned = false;
    });
    game.play(thwonk.id);
    const result = drive(game, (options) => {
      expect(options).toContain(attacker);
      expect(options).not.toContain(defender);
      expect(options).not.toContain(away);
      return [attacker];
    });
    expect(result.objects[0]).toContain(attacker);
    expect(game.state.cards[attacker]!.stunned).toBe(true);
    expect(game.state.cards[defender]!.stunned).toBeFalsy();
    expect(game.state.cards[away]!.stunned).toBeFalsy();
  });

  it("paid Repeat stuns a second attacking unit and spends 2 Energy", () => {
    const { game, attacker, otherAttacker } = combat();
    game.edit((draft) => {
      draft.runePools.p1.energy = 2;
    });
    game.play(thwonk.id);
    let call = 0;
    const result = drive(
      game,
      (options) => {
        const pick = options.includes(attacker) && call === 0 ? attacker : otherAttacker;
        call += 1;
        return [pick];
      },
      true,
    );
    expect(result.objects).toHaveLength(2);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.cards[attacker]!.stunned).toBe(true);
    expect(game.state.cards[otherAttacker]!.stunned).toBe(true);
  });

  it("declined Repeat stuns once and keeps the 2 Energy", () => {
    const { game, attacker } = combat();
    game.edit((draft) => {
      draft.runePools.p1.energy = 2;
    });
    game.play(thwonk.id);
    const result = drive(game, () => [attacker], false);
    expect(result.objects).toHaveLength(1);
    expect(game.state.runePools.p1.energy).toBe(2);
    expect(game.state.cards[attacker]!.stunned).toBe(true);
  });

  it("rejects with no attacking unit (only a defender in a Base)", () => {
    const game = makeGame(
      {
        p1: { hand: [thwonk.id], base: [sergeant.id] },
        p2: { base: [poro.id] },
      },
      defs,
    );
    expect(rejectionOf(() => game.play(thwonk.id)).code).toBe("no_legal_targets");

    const onlyDefender = makeGame(
      {
        p1: { hand: [thwonk.id], base: [sergeant.id] },
        p2: { base: [poro.id, sergeant.id] },
      },
      defs,
    );
    const [attacker] = namedIn(onlyDefender, "p1", "base", sergeant.id);
    const [defender] = namedIn(onlyDefender, "p2", "base", sergeant.id);
    placeAt(onlyDefender, 0, "p2", [defender!]);
    attack(onlyDefender, [attacker!]);
    settle(onlyDefender);
    // The attacker is the only attacking unit; remove it from combat by moving it home.
    onlyDefender.edit((draft) => {
      draft.battlefields[0]!.units = draft.battlefields[0]!.units.filter((id) => id !== attacker);
      draft.players.p1.base.push(attacker!);
      draft.showdown = {
        ...draft.showdown!,
        combat: {
          ...draft.showdown!.combat!,
          designations: { [defender!]: "defender" },
        },
      };
    });
    expect(rejectionOf(() => onlyDefender.play(thwonk.id)).code).toBe("no_legal_targets");
  });

  it("replays deterministically", () => {
    const run = () => {
      const { game, attacker } = combat();
      game.play(thwonk.id);
      drive(game, () => [attacker]);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
