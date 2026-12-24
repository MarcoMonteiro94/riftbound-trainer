"use client";

/**
 * O rascunho do sideboard como estado de React, sem saber de onde a lista vem
 * (#1488): a série online usa `useSideboardDraft`, e outra tela pode usar só este.
 */

import { useMemo, useState } from "react";
import type { DeckList } from "@/lib/sim/cards";
import {
  championChoices,
  chooseChampion,
  draftCounts,
  draftOf,
  draftProblem,
  moveCard,
  type DraftCounts,
  type SideboardDraft,
  type Zone,
} from "../sideboard-draft";

export interface LooseSideboard {
  /** The list the swaps apply to: the previous game's. */
  readonly list: DeckList;
  readonly draft: SideboardDraft;
  readonly counts: DraftCounts;
  /** What is missing for a complete deck ("Take 1 card out"); null when complete. */
  readonly problem: string | null;
  /** The last draft with a complete deck: what a closing window takes. */
  readonly lastComplete: SideboardDraft;
  readonly champions: readonly string[];
  move(name: string, from: Zone): void;
  chooseChampion(name: string): void;
  reset(): void;
  restore(draft: SideboardDraft): void;
}

interface Kept {
  /** One window of one series: another one starts over. */
  readonly key: string;
  readonly draft: SideboardDraft;
  readonly complete: SideboardDraft;
}

/**
 * `list` is the previous game's deck and `current` the one the next game would
 * start with. While `locked` (ready) the screen shows `current`.
 */
export function useLooseSideboard(
  list: DeckList | undefined,
  current: DeckList | undefined,
  key: string,
  locked: boolean,
): LooseSideboard | null {
  const [kept, setKept] = useState<Kept | null>(null);
  const sent = useMemo(() => (current === undefined ? null : draftOf(current)), [current]);
  const champions = useMemo(() => (list === undefined ? [] : championChoices(list)), [list]);
  if (list === undefined || sent === null) return null;

  const mine = kept?.key === key ? kept : null;
  const draft = locked ? sent : (mine?.draft ?? sent);
  const change = (apply: (from: SideboardDraft) => SideboardDraft) => {
    if (locked) return;
    setKept((previous) => {
      const from = previous?.key === key ? previous : { key, draft: sent, complete: sent };
      const next = apply(from.draft);
      const complete = draftProblem(list, next) === null ? next : from.complete;
      return { key, draft: next, complete };
    });
  };

  return {
    list,
    draft,
    counts: draftCounts(list, draft),
    problem: draftProblem(list, draft),
    lastComplete: mine?.complete ?? sent,
    champions,
    move: (name, from) => change((at) => moveCard(at, name, from)),
    chooseChampion: (name) => change((at) => chooseChampion(at, name)),
    reset: () => change(() => draftOf(list)),
    restore: (next) => change(() => next),
  };
}
