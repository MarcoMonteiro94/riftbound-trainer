import { produce, type Draft } from "immer";
import { describe, expect, it } from "vitest";
import {
  assertConservation,
  DEFAULT_RULES,
  moveCard,
  recallAttackers,
  type CardInstanceId,
  type CombatContext,
  type GameEvent,
  type GameState,
} from "@/lib/sim/engine";
import { buildState } from "./fixtures/build-state";

interface ForgeOptions {
  /** Extra loose Gear at the battlefield, not attached to any unit. */
  readonly looseGear?: number;
}

/**
 * A Combat at the first battlefield in its Resolution Step, p1 attacking with a
 * single equipped unit against p2's surviving Defender: exactly the state in
 * which Combat Cleanup step 3d (`recallAttackers`, 468.1.a.2) recalls the
 * Attackers (459, 460).
 */
function forgedRecall(options: ForgeOptions = {}) {
  const loose = Array.from({ length: options.looseGear ?? 0 }, () => "t-gear");
  const base = buildState({
    p1: { base: ["t-unit", "t-gear", ...loose] },
    p2: { base: ["t-unit"] },
  });
  const [attacker, gear] = base.players.p1.base as CardInstanceId[];
  const [defender] = base.players.p2.base as CardInstanceId[];
  const looseGear = base.players.p1.base.slice(2);
  const bf = base.battlefields[0]!.card;
  const state = produce(base, (draft) => {
    moveCard(draft, attacker!, { zone: "battlefield", battlefield: 0, slot: "units" });
    moveCard(draft, gear!, { zone: "battlefield", battlefield: 0, slot: "gear" });
    for (const id of looseGear) {
      moveCard(draft, id, { zone: "battlefield", battlefield: 0, slot: "gear" });
    }
    moveCard(draft, defender!, { zone: "battlefield", battlefield: 0, slot: "units" });
    draft.cards[gear!]!.attachedTo = attacker;
    draft.cards[attacker!]!.attachments = [gear!];
    const field = draft.battlefields[0]!;
    field.controller = "p2";
    field.contestedBy = "p1";
    draft.showdown = {
      battlefield: bf,
      kind: "combat",
      focus: null,
      focusPasses: [],
      combat: {
        attacker: "p1",
        defender: "p2",
        designations: {
          [attacker!]: "attacker",
          [defender!]: "defender",
        },
        step: "resolution",
      },
    };
  });
  assertConservation(state);
  return { state, attacker: attacker!, gear: gear!, defender: defender!, looseGear, bf };
}

function runRecall(state: GameState): { state: GameState; events: GameEvent[]; recalled: boolean } {
  const events: GameEvent[] = [];
  let recalled = false;
  const next = produce(state, (draft: Draft<GameState>) => {
    const ctx: CombatContext = { defs: {}, events, rules: DEFAULT_RULES };
    recalled = recallAttackers(draft, ctx);
  });
  assertConservation(next);
  return { state: next, events, recalled };
}

describe("recallAttackers carries Attachments (718.5.c/459.1, #1137)", () => {
  it("moves the attacker's attached Gear to the Base with it, leaving no orphan in bf.gear", () => {
    const { state, attacker, gear, bf } = forgedRecall();
    const { state: next, events, recalled } = runRecall(state);

    expect(recalled).toBe(true);
    const field = next.battlefields[0]!;
    expect(field.units.map((id) => id)).not.toContain(attacker);
    expect(field.units).toEqual([state.battlefields[0]!.units[1]!]);
    expect(field.gear).not.toContain(gear);
    expect(next.players.p1.base).toContain(attacker);
    expect(next.players.p1.base).toContain(gear);
    // The Attachment stays attached to the Top-Most Card and shares its Location.
    expect(next.cards[gear]!.attachedTo).toBe(attacker);
    expect(next.cards[attacker]!.attachments).toEqual([gear]);
    expect(next.cards[attacker]!.controller).toBe("p1");
    expect(events).toContainEqual({ kind: "recalled", card: attacker, seat: "p1" });
    expect(next.showdown?.combat?.recalled).toBe(true);
    expect(bf).toBe(field.card);
  });

  it("keeps Gear that was not attached to an Attacker at the battlefield", () => {
    const { state, attacker, gear, looseGear } = forgedRecall({ looseGear: 1 });
    const [loose] = looseGear;
    const { state: next } = runRecall(state);

    expect(next.battlefields[0]!.gear).toEqual([loose]);
    expect(next.players.p1.base).toContain(attacker);
    expect(next.players.p1.base).toContain(gear);
    expect(next.players.p1.base).not.toContain(loose);
    expect(next.cards[loose!]!.attachedTo).toBeUndefined();
  });

  it("does nothing when no Defender is still present (Attackers stay)", () => {
    const { state, attacker, gear, defender } = forgedRecall();
    const noDefender = produce(state, (draft) => {
      const gone = moveCard(draft, defender, { zone: "trash", seat: "p2" });
      draft.cards[gone]!.defId = "t-unit";
    });
    const { state: next, events, recalled } = runRecall(noDefender);

    expect(recalled).toBe(false);
    expect(next.battlefields[0]!.units).toContain(attacker);
    expect(next.battlefields[0]!.gear).toContain(gear);
    expect(events).toEqual([]);
  });

  it("is deterministic and replayable (same state hash after recall)", () => {
    const first = forgedRecall().state;
    const second = forgedRecall().state;
    expect(runRecall(first).state).toEqual(runRecall(second).state);
  });
});
