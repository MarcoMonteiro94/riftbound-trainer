"use client";

/**
 * O destaque de cartas da mesa (#121): o log de turno diz quais cartas destacar
 * (passar o mouse ou tocar no nome) e cada `Card` lê aqui se é uma delas.
 */

import { createContext, useContext, useEffect, useRef } from "react";

const NONE: ReadonlySet<string> = new Set();

export const HighlightContext = createContext<ReadonlySet<string>>(NONE);

/** Marca e traz para a área visível o objeto referenciado pelo log. */
export function useLogHighlight<Element extends HTMLElement>(id: string) {
  const highlighted = useContext(HighlightContext).has(id);
  const ref = useRef<Element>(null);
  useEffect(() => {
    if (highlighted) ref.current?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [highlighted]);
  return { ref, "data-highlighted": highlighted || undefined };
}
