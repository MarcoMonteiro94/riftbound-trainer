"use client";

import { createContext, useContext } from "react";

/** Como o outro assento se chama na UI: "Bot" numa partida contra o bot (#749, #759). */
export type OpponentName = "Opponent" | "Bot";

const OpponentNameContext = createContext<OpponentName>("Opponent");

export const OpponentNameProvider = OpponentNameContext.Provider;

export function useOpponentName(): OpponentName {
  return useContext(OpponentNameContext);
}

/** "Opponent's" / "Bot's". */
export function possessive(name: OpponentName): string {
  return `${name}'s`;
}
