import { describe, expect, it } from "vitest";
import {
  HIDDEN_DEF_ID,
  hashState,
  legalIntents,
  projectState,
  type CardDefinition,
  type CardInstanceId,
} from "@/lib/sim/engine";
import {
  calmRune,
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
  type Game,
} from "../scripts/lot-323/helpers";
import { driveWith } from "../scripts/lot-330/helpers";

const angel = free("Guardian Angel");
const poro = free("Daring Poro");
const other = free("Pouty Poro");
const sergeant = free("Vanguard Sergeant");
// 8 Might: survives the Guardian Angel unit's combat damage even with the printed +1 Might (#777).
const brute = free("Angler Wyrm");
const deathFromBelow = free("Death from Below");

const killProbe: CardDefinition = {
  id: "kill-probe",
  name: "Kill Probe",
  type: "spell",
  domains: ["fury"],
  energyCost: 0,
  powerCost: [],
  tags: [],
};
const KILL_SCRIPT = {
  name: "Kill Probe",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "target" },
      { kind: "kill", target: { bound: "target" } },
    ],
  },
};

const twoKills: CardDefinition = {
  id: "two-kills",
  name: "Two Kills",
  type: "spell",
  domains: ["fury"],
  energyCost: 0,
  powerCost: [],
  tags: [],
};
const TWO_KILLS_SCRIPT = {
  name: "Two Kills",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 2 }, bind: "targets" },
      { kind: "kill", target: { bound: "targets" } },
    ],
  },
};

function equip(game: Game, gearId: CardInstanceId, targetId: CardInstanceId) {
  const intent = legalIntents(game.state, "p1", game.defs).find(
    (candidate) =>
      candidate.type === "activateAbility" &&
      candidate.sourceId === gearId &&
      candidate.abilityId === "kw:equip:0",
  );
  expect(intent, "Equip intent").toBeDefined();
  game.apply(intent!);
  if (game.state.pendingDecision !== null) game.decide([targetId]);
  resolveAll(game);
  expect(game.state.cards[gearId]!.attachedTo).toBe(targetId);
}

function cast(game: Game, defId: string, targets: readonly CardInstanceId[] = []) {
  game.play(defId);
  driveWith(game, (decision) => {
    if (decision.kind === "chooseObjects") {
      const options = decision.options as readonly CardInstanceId[];
      if (targets.length > 0 && targets.every((id) => options.includes(id))) return [...targets];
      return [options[0]!];
    }
    // Death from Below's "do this" replay (#1405): declined.
    if (decision.kind === "yesNo") return false;
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
}

describe("Guardian Angel: if I would die, kill Guardian Angel instead, heal me, exhaust me, and recall me (#632)", () => {
  const defs = defsOf(
    angel,
    poro,
    other,
    sergeant,
    brute,
    deathFromBelow,
    killProbe,
    twoKills,
    calmRune,
  );

  it("replaces lethal combat damage: Guardian Angel dies, the unit is healed, exhausted and recalled", () => {
    const game = makeGame(
      {
        p1: { base: [angel.id, poro.id], runes: [calmRune.id] },
        p2: { base: [brute.id] },
      },
      defs,
    );
    const [gear] = namedIn(game, "p1", "base", angel.id);
    const [equipped] = namedIn(game, "p1", "base", poro.id);
    const [defender] = namedIn(game, "p2", "base", brute.id);
    placeAt(game, 0, "p2", [defender!]);
    equip(game, gear!, equipped!);

    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [equipped!],
      destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    expect(game.state.showdown?.kind).toBe("combat");
    game.apply({ type: "passFocus", seat: "p1" });
    game.apply({ type: "passFocus", seat: "p2" });

    expect(game.state.cards[equipped!]).toMatchObject({ damage: 0, exhausted: true });
    expect(game.state.cards[equipped!]!.attachedTo).toBeUndefined();
    expect(game.state.players.p1.base).toContain(equipped!);
    expect(game.state.battlefields[0]!.units).toEqual([defender!]);
    expect(namedIn(game, "p1", "trash", angel.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", poro.id)).toHaveLength(0);
    expect(game.state.cards[gear!]).toBeUndefined();
  });

  it("replaces a kill by spell: Guardian Angel dies instead and the unit is recalled healed and exhausted", () => {
    const game = makeGame(
      {
        p1: { base: [angel.id, poro.id], hand: [deathFromBelow.id], runes: [calmRune.id] },
        p2: {},
      },
      defs,
    );
    const [gear] = namedIn(game, "p1", "base", angel.id);
    const [equipped] = namedIn(game, "p1", "base", poro.id);
    placeAt(game, 0, "p1", [equipped!]);
    equip(game, gear!, equipped!);
    game.edit((draft) => {
      draft.cards[equipped!]!.damage = 2;
    });

    cast(game, deathFromBelow.id, [equipped!]);

    expect(game.state.cards[equipped!]).toMatchObject({ damage: 0, exhausted: true });
    expect(game.state.players.p1.base).toContain(equipped!);
    expect(game.state.battlefields[0]!.units).toEqual([]);
    expect(namedIn(game, "p1", "trash", angel.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", poro.id)).toHaveLength(0);
  });

  it("two kills in one resolution: only the equipped unit is saved and Guardian Angel dies once", () => {
    const game = makeGame(
      {
        p1: {
          base: [angel.id, poro.id, other.id],
          hand: [twoKills.id],
          runes: [calmRune.id],
        },
        p2: {},
      },
      defs,
      [TWO_KILLS_SCRIPT],
    );
    const [gear] = namedIn(game, "p1", "base", angel.id);
    const [equipped] = namedIn(game, "p1", "base", poro.id);
    const [bystander] = namedIn(game, "p1", "base", other.id);
    equip(game, gear!, equipped!);

    cast(game, twoKills.id, [equipped!, bystander!]);

    expect(game.state.cards[equipped!]).toMatchObject({ damage: 0, exhausted: true });
    expect(game.state.players.p1.base).toContain(equipped!);
    expect(game.state.cards[bystander!]).toBeUndefined();
    expect(namedIn(game, "p1", "trash", angel.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", other.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", poro.id)).toHaveLength(0);
  });

  it("after Guardian Angel dies, the next death of the unit is not replaced", () => {
    const game = makeGame(
      {
        p1: {
          base: [angel.id, poro.id],
          hand: [killProbe.id, killProbe.id],
          runes: [calmRune.id],
        },
        p2: {},
      },
      defs,
      [KILL_SCRIPT],
    );
    const [gear] = namedIn(game, "p1", "base", angel.id);
    const [equipped] = namedIn(game, "p1", "base", poro.id);
    equip(game, gear!, equipped!);

    cast(game, killProbe.id, [equipped!]);
    expect(game.state.cards[equipped!]).toBeDefined();
    expect(namedIn(game, "p1", "trash", angel.id)).toHaveLength(1);

    cast(game, killProbe.id, [equipped!]);
    expect(game.state.cards[equipped!]).toBeUndefined();
    expect(namedIn(game, "p1", "trash", poro.id)).toHaveLength(1);
  });

  it("does not replace the death of an un-equipped unit", () => {
    const game = makeGame(
      {
        p1: { base: [angel.id, poro.id, other.id], hand: [killProbe.id] },
        p2: {},
      },
      defs,
      [KILL_SCRIPT],
    );
    const [gear] = namedIn(game, "p1", "base", angel.id);
    const [equipped] = namedIn(game, "p1", "base", poro.id);
    const [bystander] = namedIn(game, "p1", "base", other.id);
    game.edit((draft) => {
      draft.runePools.p1.power.calm = 1;
    });
    const intent = legalIntents(game.state, "p1", game.defs).find(
      (candidate) =>
        candidate.type === "activateAbility" &&
        candidate.sourceId === gear &&
        candidate.abilityId === "kw:equip:0",
    )!;
    game.apply(intent);
    if (game.state.pendingDecision !== null) game.decide([equipped!]);
    resolveAll(game);

    cast(game, killProbe.id, [bystander!]);
    expect(game.state.cards[bystander!]).toBeUndefined();
    expect(game.state.cards[equipped!]).toBeDefined();
    expect(namedIn(game, "p1", "trash", other.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", angel.id)).toHaveLength(0);
  });

  it("is deterministic on replay and keeps hidden hands hidden", () => {
    const run = () => {
      const game = makeGame(
        {
          p1: {
            base: [angel.id, poro.id],
            hand: [killProbe.id],
            mainDeck: Array<string>(4).fill(poro.id),
            runes: [calmRune.id],
          },
          p2: { hand: [sergeant.id], mainDeck: Array<string>(4).fill(sergeant.id) },
        },
        defs,
        [KILL_SCRIPT],
      );
      const [gear] = namedIn(game, "p1", "base", angel.id);
      const [equipped] = namedIn(game, "p1", "base", poro.id);
      game.edit((draft) => {
        draft.battlefields[0]!.units.push(equipped!);
        draft.players.p1.base = draft.players.p1.base.filter((id) => id !== equipped);
      });
      equip(game, gear!, equipped!);
      cast(game, killProbe.id, [equipped!]);
      return game;
    };
    const first = run();
    const second = run();
    expect(hashState(first.state)).toBe(hashState(second.state));
    const opponent = projectState(first.state, "p2");
    for (const handle of opponent.players.p1.hand) {
      expect(opponent.cards[handle]).toMatchObject({ defId: HIDDEN_DEF_ID });
    }
  });
});
