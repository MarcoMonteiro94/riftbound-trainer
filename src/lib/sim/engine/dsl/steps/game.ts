/**
 * Rule/state steps (E7, #299): winning the game directly, adding a
 * battlefield token, replacing a battlefield with a token and returning the
 * Chosen Champion to an empty Champion Zone (Hallowed Tomb).
 */

import { addBattlefieldToken, replaceBattlefieldWithToken } from "../../battlefields";
import { winGame } from "../../points";
import { opponentOf, type CardInstanceId, type GameState, type Seat } from "../../types";
import { locateCard, moveCard } from "../../zones";
import type { BattlefieldTokenName } from "../token";
import type { StepHandler } from "../interpreter";
import { referencedObjects, type ObjectRef } from "./status";

/** 195–196: the player (`you` by default) wins the game now. */
export interface WinTheGameStep {
  readonly kind: "winTheGame";
  readonly player?: "you" | "opponent";
  readonly bind?: string;
}

/** 170: add a battlefield token (Brush, Baron Pit) to the board. */
export interface AddBattlefieldTokenStep {
  readonly kind: "addBattlefieldToken";
  readonly token: BattlefieldTokenName;
  readonly ifAbsent?: true;
  readonly bind?: string;
}

/** 170, 190: replace a battlefield with a battlefield token, keeping its state. */
export interface ReplaceBattlefieldStep {
  readonly kind: "replaceBattlefield";
  readonly token: BattlefieldTokenName;
  readonly target?: ObjectRef;
  readonly bind?: string;
}

/** 107.4, 112: return the Chosen Champion from the Trash to an empty Champion Zone. */
export interface ReturnToChampionZoneStep {
  readonly kind: "returnToChampionZone";
  readonly target: ObjectRef;
  readonly bind?: string;
}

declare module "../step" {
  interface StepKinds {
    winTheGame: WinTheGameStep;
    addBattlefieldToken: AddBattlefieldTokenStep;
    replaceBattlefield: ReplaceBattlefieldStep;
    returnToChampionZone: ReturnToChampionZoneStep;
  }
}

const winTheGame: StepHandler<WinTheGameStep> = {
  run: (draft, step, env) => {
    if (draft.status.kind !== "playing") return { did: false, value: [] };
    const seat: Seat =
      step.player === "opponent" ? opponentOf(env.frame.controller) : env.frame.controller;
    env.ctx.events.push(winGame(draft, seat, "victory"));
    return { did: true, value: seat };
  },
};

const addBattlefield: StepHandler<AddBattlefieldTokenStep> = {
  run: (draft, step, env) => {
    const result = addBattlefieldToken(draft, step.token, env.frame.controller, {
      ifAbsent: step.ifAbsent === true,
    });
    return { did: result.added, value: [result.card] };
  },
};

const replaceBattlefield: StepHandler<ReplaceBattlefieldStep> = {
  run: (draft, step, env) => {
    const state = draft as GameState;
    let targets: CardInstanceId[];
    if (step.target === undefined) {
      const event = env.frame.eventBattlefield ?? env.evalCtx.eventBattlefield;
      targets = event === undefined ? [] : [event];
    } else {
      targets = referencedObjects(state, step.target, env);
    }
    const replaced: CardInstanceId[] = [];
    for (const id of targets) {
      if (locateCard(draft as GameState, id)?.zone !== "battlefieldCard") continue;
      const next = replaceBattlefieldWithToken(draft, id, step.token);
      if (next !== null) replaced.push(next);
    }
    return { did: replaced.length > 0, value: replaced };
  },
};

const returnToChampionZone: StepHandler<ReturnToChampionZoneStep> = {
  run: (draft, step, env) => {
    const state = draft as GameState;
    const candidates = referencedObjects(state, step.target, env);
    const moved: CardInstanceId[] = [];
    for (const id of candidates) {
      const card = draft.cards[id];
      if (card === undefined || card.chosenChampion !== true) continue;
      const where = locateCard(state, id);
      if (where?.zone !== "trash" || where.seat !== card.owner) continue;
      if (draft.players[card.owner].championZone.length > 0) continue;
      moved.push(moveCard(draft, id, { zone: "championZone", seat: card.owner }));
    }
    return { did: moved.length > 0, value: moved };
  },
};

export const GAME_STEP_HANDLERS: Readonly<Record<string, StepHandler>> = Object.freeze({
  winTheGame: winTheGame as StepHandler,
  addBattlefieldToken: addBattlefield as StepHandler,
  replaceBattlefield: replaceBattlefield as StepHandler,
  returnToChampionZone: returnToChampionZone as StepHandler,
});
