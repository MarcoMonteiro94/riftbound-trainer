"use client";

/**
 * O feedback de jogada (#269) chega às cartas e aos battlefields pelo contexto,
 * como o destaque do log (#121): cada peça lê se acabou de mudar e pinta uma
 * camada curta (não-bloqueante) por cima do estado final.
 */

import { createContext, useContext } from "react";
import {
  EMPTY_FEEDBACK,
  type BattlefieldFeedback,
  type CardFeedback,
  type MatchFeedback,
} from "@/lib/sim/client/feedback";

export const FeedbackContext = createContext<MatchFeedback>(EMPTY_FEEDBACK);

export function useCardFeedback(id: string): CardFeedback | undefined {
  return useContext(FeedbackContext).cards.get(id);
}

export function useBattlefieldFeedback(id: string): BattlefieldFeedback | undefined {
  return useContext(FeedbackContext).battlefields.get(id);
}
