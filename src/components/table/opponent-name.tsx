"use client";

import { createContext, useContext } from "react";

/** Como o outro assento se chama na UI: "Bot" contra o bot, "Opponent" ou o nome online. */
export type OpponentName = string;

const OpponentNameContext = createContext<OpponentName>("Opponent");

export const OpponentNameProvider = OpponentNameContext.Provider;

export function useOpponentName(): OpponentName {
  return useContext(OpponentNameContext);
}

/** "Opponent's" / "Bot's". */
export function possessive(name: OpponentName): string {
  return `${name}'s`;
}
