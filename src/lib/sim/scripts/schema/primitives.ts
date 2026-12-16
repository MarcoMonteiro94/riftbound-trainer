import { z } from "zod";

import type {
  BoundRef,
  ChooserExpr,
  PlayerExpr,
  PrintedCostValue,
  SeatOrder,
} from "@/lib/sim/engine";

/**
 * A binding name, an ability id, a card name: non-empty and without
 * surrounding whitespace (rejected, not trimmed, so a name stays as written
 * and two spellings of one name cannot both pass the duplicate check).
 */
export const nameSchema = z
  .string()
  .min(1)
  .refine((value) => value === value.trim(), "no surrounding whitespace");

export const boundRefSchema = z.strictObject({ bound: nameSchema }) satisfies z.ZodType<BoundRef>;

/** A player relative to the effect's controller, owner of a bound object, or the event's player. */
export const playerExprSchema: z.ZodType<PlayerExpr> = z.union([
  z.enum(["you", "opponent", "eventPlayer"]),
  z.strictObject({ ownerOf: boundRefSchema }),
  z.strictObject({ controllerOf: boundRefSchema }),
  z.strictObject({ boundPlayer: boundRefSchema }),
]);

/** Who makes a choice: a relative player, or `"each"` for every seat in order. */
export const chooserExprSchema: z.ZodType<ChooserExpr> = z.union([
  playerExprSchema,
  z.literal("each"),
]);

export const seatOrderSchema: z.ZodType<SeatOrder> = z.enum(["turnPlayer", "actor", "opponent"]);

/** A keyword cost read from the card's printed cost ("[Repeat] equal to its cost"). */
export const printedCostValueSchema = z.strictObject({
  printedCost: z.literal(true),
}) satisfies z.ZodType<PrintedCostValue>;
