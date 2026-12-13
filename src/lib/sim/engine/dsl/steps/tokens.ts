/** Create a token directly at a Location (440), or queue a token to be played (420). */
import { applyContested } from "../../battlefields";
import { pushPending } from "../../chain";
import { markCleanup } from "../../cleanup";
import { InternalEngineError } from "../../errors";
import { PLAY_GEAR, PLAY_UNIT } from "../../play";
import type { CardInstanceId, ChainItemPayload, GameState, Location } from "../../types";
import { locateCard, mintInstanceId } from "../../zones";
import type { Amount } from "../amount";
import { evaluateAmount } from "../evaluate";
import type { StepEnv, StepHandler } from "../interpreter";
import { grantTokenKeywords, tokenDefinitionId } from "../token";
import type { KeywordInstance } from "../keyword";

interface TokenInstruction {
  readonly token: string;
  readonly count: Amount;
  readonly location: Location | "base" | "here";
  readonly exhausted?: boolean;
  readonly keywords?: readonly KeywordInstance[];
}

export interface PlayTokenStep extends TokenInstruction {
  readonly kind: "playToken";
}

export interface CreateTokenStep extends TokenInstruction {
  readonly kind: "createToken";
  readonly bind?: string;
}

declare module "../step" {
  interface StepKinds {
    playToken: PlayTokenStep;
    createToken: CreateTokenStep;
  }
}

function destination(state: GameState, step: TokenInstruction, env: StepEnv): Location | null {
  const { controller, source } = env.frame;
  if (step.location === "base") return { kind: "base", seat: controller };
  if (step.location !== "here") return step.location;
  const from = source === null ? null : locateCard(state, source);
  if (from?.zone === "base") return { kind: "base", seat: controller };
  if (from?.zone === "battlefield" || from?.zone === "battlefieldCard") {
    return { kind: "battlefield", id: state.battlefields[from.battlefield]!.card };
  }
  return null;
}

const tokens: StepHandler<PlayTokenStep | CreateTokenStep> = {
  run(draft, step, env) {
    const state = draft as GameState;
    const { controller } = env.frame;
    const defId = tokenDefinitionId(step.token);
    const def = Object.hasOwn(env.ctx.defs, defId) ? env.ctx.defs[defId] : undefined;
    if (def?.type !== "unit" && def?.type !== "gear") {
      throw new InternalEngineError(`No unit or gear token definition for ${step.token}`);
    }
    const count = evaluateAmount(state, step.count, env.evalCtx);
    if (!Number.isSafeInteger(count) || count < 0 || count > 1000) {
      throw new InternalEngineError("Token count must be a whole number from 0 to 1000");
    }
    const location = destination(state, step, env);
    if (location === null) return { did: false };
    const index =
      location.kind === "battlefield"
        ? state.battlefields.findIndex((bf) => bf.card === location.id)
        : -1;
    if (location.kind === "base" ? location.seat !== controller : index < 0) {
      return { did: false };
    }

    const exhausted = step.exhausted ?? def.type === "unit";
    const created: CardInstanceId[] = [];
    for (let i = 0; i < count; i += 1) {
      const id = mintInstanceId(draft);
      draft.cards[id] = {
        id,
        defId,
        owner: controller,
        controller,
        token: true,
        exhausted,
        damage: 0,
        damageBy: {},
        lastDamage: null,
        timestamp: draft.nextTimestamp++,
      };
      if (step.kind === "playToken") {
        pushPending(draft, {
          kind: "card",
          controller,
          sourceId: id,
          createdToken: true,
          payload: {
            type: def.type === "unit" ? PLAY_UNIT : PLAY_GEAR,
            location,
            exhausted,
            keywords: step.keywords ?? [],
          } as unknown as ChainItemPayload,
        });
      } else {
        if (index < 0) {
          draft.players[controller].base.push(id);
        } else if (def.type === "unit") {
          draft.battlefields[index]!.units.push(id);
          applyContested(draft, index, controller);
        } else {
          draft.battlefields[index]!.gear.push(id);
        }
        grantTokenKeywords(draft, id, step.keywords ?? [], env.ctx);
        markCleanup(draft, "boardChange");
        created.push(id);
      }
    }
    return { did: count > 0, value: created };
  },
};

export const TOKEN_STEP_HANDLERS = {
  playToken: tokens as StepHandler,
  createToken: tokens as StepHandler,
};
