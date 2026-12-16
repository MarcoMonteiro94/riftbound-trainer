import { produce, type Draft } from "immer";
import { expect } from "vitest";
import {
  applyIntent,
  type CardDefinitionMap,
  type GameState,
  type IntentInput,
  type PlayerZones,
  type Seat,
} from "@/lib/sim/engine";
import { buildScriptMap } from "@/lib/sim/scripts";
import { buildState, type BuildOptions } from "../engine/fixtures/build-state";
import { DECK_DEFS } from "../engine/fixtures/decks";

type PlayOptions = Omit<Extract<IntentInput, { type: "playCard" }>, "type" | "cardId" | "seat"> & {
  seat?: Seat;
};
type DecideOptions = Pick<Extract<IntentInput, { type: "decide" }>, "payWith">;
type Zone = {
  [K in keyof PlayerZones]-?: PlayerZones[K] extends readonly string[] ? K : never;
}[keyof PlayerZones];
const EMPTY_SEAT = { legend: "", mainDeck: [] };

/** Starts in p1's Main Phase. Pass unscripted definitions keyed by definition ID. */
export function scenario(
  setup: Omit<BuildOptions, "turnPlayer">,
  definitions: CardDefinitionMap,
  scripts: readonly unknown[],
) {
  const scriptMap = buildScriptMap(scripts);
  let state = buildState({
    ...setup,
    p1: { ...EMPTY_SEAT, ...setup.p1 },
    p2: { ...EMPTY_SEAT, ...setup.p2 },
  });
  const battlefieldDefs = Object.fromEntries(
    state.battlefields.map(({ card }) => {
      const id = state.cards[card]!.defId;
      return [id, DECK_DEFS[id]!];
    }),
  );
  const defs: CardDefinitionMap = Object.fromEntries(
    Object.entries({ ...battlefieldDefs, ...definitions }).map(([id, definition]) => {
      const script = Object.hasOwn(scriptMap, definition.name)
        ? scriptMap[definition.name]
        : undefined;
      if (!script) return [id, definition];
      return [
        id,
        {
          ...definition,
          abilities: script.abilities,
          keywords: [...(definition.keywords ?? []), ...(script.keywords ?? [])],
          effect: script.effect ?? definition.effect,
          ...(script.asPlayed ? { asPlayed: script.asPlayed } : {}),
          effectText: script.effectText ?? definition.effectText,
          mightBonus: script.mightBonus ?? definition.mightBonus,
          additionalCosts: script.additionalCosts ?? definition.additionalCosts,
          ...(script.anyNumberOfBuffs ? { anyNumberOfBuffs: true as const } : {}),
          ...(script.empowerLimit !== undefined ? { empowerLimit: script.empowerLimit } : {}),
        },
      ];
    }),
  );
  for (const { defId } of Object.values(state.cards)) {
    if (!Object.hasOwn(defs, defId)) throw new Error(`Missing card definition: ${defId}`);
  }
  function apply(intent: IntentInput) {
    const result = applyIntent(state, intent, defs);
    state = result.state;
    return result;
  }
  function priority(): Seat {
    if (state.chain.priority === null) throw new Error("No player has Priority");
    return state.chain.priority;
  }
  return {
    get state() {
      return state;
    },
    defs,
    apply,
    /** Plays the first matching copy in hand, then in the Champion Zone. */
    play(defId: string, { seat = priority(), ...options }: PlayOptions = {}) {
      const { hand, championZone } = state.players[seat];
      const cardId = [...hand, ...championZone].find((id) => state.cards[id]?.defId === defId);
      if (!cardId) throw new Error(`${seat} cannot find ${defId} in hand or the Champion Zone`);
      return apply({ ...options, type: "playCard", seat, cardId });
    },
    /** Changes the state directly, to stage a board a test starts from. */
    edit(change: (draft: Draft<GameState>) => void) {
      state = produce(state, change);
    },
    /** Completes the current sequence of Priority passes, if a Chain Item is waiting. */
    passBoth() {
      if (state.chain.items.length === 0) return;
      const needsBoth = state.chain.passes.length === 0;
      apply({ type: "passPriority", seat: priority() });
      if (needsBoth) apply({ type: "passPriority", seat: priority() });
    },
    decide(answer: unknown, options: DecideOptions = {}) {
      const decision = state.pendingDecision;
      if (decision === null) throw new Error("There is no pending decision");
      return apply({
        ...options,
        type: "decide",
        seat: decision.seat,
        decisionId: decision.id,
        answer,
      });
    },
    /** Asserts the complete zone in order, including duplicate copies. */
    expectZone(seat: Seat, zone: Zone, expected: readonly string[]) {
      expect(state.players[seat][zone].map((id) => state.cards[id]!.defId)).toEqual(expected);
    },
  };
}
