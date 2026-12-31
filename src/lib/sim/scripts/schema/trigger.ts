import { z } from "zod";

import {
  GAME_PHASES,
  type GameEventKind,
  type RuneAbility,
  type TriggerCondition,
} from "@/lib/sim/engine";

import { conditionSchema } from "./condition";
import { numberComparisonSchema } from "./amount";
import { objectFilterSchema } from "./filter";

/**
 * Every `GameEvent` kind. The `satisfies` below fails the typecheck when the
 * engine adds a kind that is missing here (or this lists one it lacks).
 */
const GAME_EVENT_KINDS = [
  "turnStarted",
  "phaseStarted",
  "stepStarted",
  "burnOut",
  "gameEnded",
  "runeActivated",
  "cardPlayed",
  "cardResolved",
  "attached",
  "abilityActivated",
  "cardsDrawn",
  "mulliganChosen",
  "mulligan",
  "battlefieldChosen",
  "battlefieldsRevealed",
  "coinToss",
  "turnOrderChosen",
  "decisionRequested",
  "optionalSkipped",
  "decided",
  "cleanup",
  "playedCardEntered",
  "unitKilled",
  "battlefieldControlLost",
  "recalled",
  "cardHidden",
  "hiddenRemoved",
  "pointsGained",
  "pointsLost",
  "scored",
  "finalPointDenied",
  "controlEstablished",
  "showdownStaged",
  "showdownStarted",
  "focusPassed",
  "showdownEnded",
  "combatStaged",
  "combatStarted",
  "unitDesignated",
  "combatDamageAssigned",
  "damageDealt",
  "damagePrevented",
  "unitsHealed",
  "combatEnded",
  "unitMoved",
  "controllerChanged",
  "exhausted",
  "readied",
  "stunned",
  "becameEmpowered",
  "mightChanged",
  "mightGiven",
  "becameMighty",
  "countersChanged",
  "xpChanged",
  "runesChanneled",
  "drew",
  "discarded",
  "recycled",
  "banished",
  "returnedToHand",
  "leftBoard",
  "revealed",
  "looked",
  "predicted",
  "burned",
  "targeted",
  "countered",
  "chainItemRemoved",
  "tokenCeasedToExist",
] as const satisfies readonly GameEventKind[];

type MissingKinds = Exclude<GameEventKind, (typeof GAME_EVENT_KINDS)[number]>;
const allKindsListed: [MissingKinds] extends [never] ? true : MissingKinds = true;
void allKindsListed;

export const gameEventKindSchema = z.enum(GAME_EVENT_KINDS);

export const triggerConditionSchema = z.strictObject({
  event: gameEventKindSchema,
  // Lazy so this module never reads another schema while the import graph loads.
  filter: z.lazy(() => objectFilterSchema).optional(),
  attachFilter: z.lazy(() => objectFilterSchema).optional(),
  killer: z.enum(["you", "opponent"]).optional(),
  attributedTo: z.enum(["spell", "ability"]).optional(),
  role: z.enum(["attacker", "defender"]).optional(),
  player: z.enum(["you", "opponent"]).optional(),
  method: z.enum(["conquer", "hold"]).optional(),
  beforeBattlefieldStatus: z.enum(["occupied", "uncontrolled", "open"]).optional(),
  here: z.literal(true).optional(),
  fromHere: z.literal(true).optional(),
  from: z.enum(["base", "battlefield"]).optional(),
  sourceType: z.enum(["spell", "ability"]).optional(),
  counter: z.string().min(1).optional(),
  counterChange: z.enum(["added", "removed", "spent"]).optional(),
  mightAtLeast: z.number().int().optional(),
  mightDecreasedBy: z.number().int().positive().optional(),
  combatResult: z.enum(["win", "lose", "noResult"]).optional(),
  ability: z.enum(["exhaust", "recycle"] satisfies RuneAbility[]).optional(),
  abilityCost: numberComparisonSchema.optional(),
  batch: z.literal(true).optional(),
  batchAtLeast: z.number().int().positive().optional(),
  first: z.literal(true).optional(),
  nth: z.number().int().positive().optional(),
  destination: z.lazy(() => objectFilterSchema).optional(),
  phase: z.enum(GAME_PHASES).optional(),
  // No card names the Expiration Step (317.1.b: effects reference the Ending
  // Step); a trigger there would restart it on every resolution (317.2.f).
  step: z.enum(["beginning", "scoring", "ending"]).optional(),
  condition: z.lazy(() => conditionSchema).optional(),
  playedTo: z.enum(["base", "battlefield"]).optional(),
}) satisfies z.ZodType<TriggerCondition>;
