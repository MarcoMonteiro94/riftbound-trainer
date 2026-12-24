/**
 * The match configuration: seed, mode and each seat's deck (103.2–103.5).
 *
 * The schema checks shape only. Deck legality (domain identity, copies, the
 * 40-card minimum) is Phase 6; here the main deck only has to cover the
 * opening hand plus a full mulligan, so setup can never run out of cards.
 */

import { z } from "zod";

/** Cards drawn for the opening hand (116). */
export const OPENING_HAND_SIZE = 4;
/** Most cards a player may set aside in a mulligan (117.1). */
export const MAX_MULLIGAN = 2;
/** Runes in a Rune Deck (103.4). */
export const RUNE_DECK_SIZE = 12;
/** Battlefields each player brings to a 1v1 Duel (487.4). */
export const DUEL_BATTLEFIELDS_PER_PLAYER = 3;
/** Most cards in a player's collection (cards outside the game). */
export const MAX_COLLECTION_SIZE = 60;
/** Points to win a 1v1 Duel (487.3). */
export const DUEL_VICTORY_SCORE = 8;

const defIdSchema = z.string().min(1);

export const deckConfigSchema = z.object({
  /** The Champion Legend (103.2). */
  legend: defIdSchema,
  /** The Chosen Champion (103.3.b), kept out of `mainDeck`. */
  champion: defIdSchema,
  mainDeck: z.array(defIdSchema).min(OPENING_HAND_SIZE + MAX_MULLIGAN),
  runeDeck: z.array(defIdSchema).length(RUNE_DECK_SIZE),
  battlefields: z.array(defIdSchema).length(DUEL_BATTLEFIELDS_PER_PLAYER),
  /** Neeko's extra legends chosen at deck construction (up to three, different from the starting legend). */
  sideLegends: z.array(defIdSchema).max(3).optional(),
  /** The player's collection (cards outside the game, read by Journey to the Freljord). */
  collection: z.array(defIdSchema).max(MAX_COLLECTION_SIZE).optional(),
});

export const gameConfigSchema = z.object({
  seed: z.number().int(),
  /** Phase 1 supports only the 1v1 Duel (487). */
  mode: z.literal("duel"),
  players: z.object({ p1: deckConfigSchema, p2: deckConfigSchema }),
  /**
   * Treino: força quem é o First Player (115). Sem o campo, o sorteio da seed
   * decide. O sorteio roda mesmo assim, então o resto da partida (mãos,
   * ids) é igual ao da mesma seed sem override.
   */
  firstPlayer: z.enum(["p1", "p2"]).optional(),
  /**
   * How the Setup Process runs (#606). `auto` (the default) settles the
   * battlefields, the First Player and the opening hands inside `createGame`;
   * `interactive` leaves them as the players' choices (`chooseBattlefield`,
   * `chooseTurnOrder`) before the mulligan. With `firstPlayer` set, the coin
   * toss and the turn order choice are skipped: that seat opens.
   */
  setup: z.enum(["auto", "interactive"]).default("auto"),
  /**
   * Melhor de 3 (#1487, 488.5): battlefields que a série já usou e que este
   * jogo não oferece. Ausente num jogo solto.
   */
  removedBattlefields: z
    .object({ p1: z.array(defIdSchema).optional(), p2: z.array(defIdSchema).optional() })
    .optional(),
  /**
   * Melhor de 3 (#1487): quem perdeu o jogo anterior escolhe a ordem de turno,
   * no lugar do sorteio. Só muda o setup `interactive`.
   */
  turnOrderChooser: z.enum(["p1", "p2"]).optional(),
});

export type DeckConfig = z.infer<typeof deckConfigSchema>;
export type GameConfig = z.infer<typeof gameConfigSchema>;
export type GameConfigInput = z.input<typeof gameConfigSchema>;

/** The battlefields `seat` may still bring to this game (488.5). */
export function battlefieldOptions(config: GameConfigInput, seat: "p1" | "p2"): string[] {
  const removed = config.removedBattlefields?.[seat] ?? [];
  return config.players[seat].battlefields.filter((defId) => !removed.includes(defId));
}
