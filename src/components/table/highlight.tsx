"use client";

/**
 * O destaque de cartas da mesa (#121): o log de turno diz quais cartas destacar
 * (passar o mouse ou tocar no nome) e cada `Card` lê aqui se é uma delas.
 */

import { createContext, useContext } from "react";

const NONE: ReadonlySet<string> = new Set();

export const HighlightContext = createContext<ReadonlySet<string>>(NONE);

/** O card de id `id` está destacado pelo log. */
export function useHighlighted(id: string): boolean {
  return useContext(HighlightContext).has(id);
}
