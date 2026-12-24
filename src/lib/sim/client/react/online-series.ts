"use client";

/**
 * Melhor de 3 (#1488), sem nada de visual: a série, o relógio da janela entre
 * jogos e o rascunho das trocas do sideboard, para qualquer das telas.
 */

import { useCallback, useMemo, useState, useSyncExternalStore } from "react";
import type { DeckList, SideboardChanges, SideboardResult } from "@/lib/sim/cards";
import type { RemoteMatchController } from "../online-controller";
import {
  canConcedeSeries,
  canSendReady,
  canWithdrawReady,
  seriesTimeLeft,
  type ClientSeries,
} from "../online/series-state";
import {
  EMPTY_SIDEBOARD_DRAFT,
  addSwap,
  cardsLeft,
  championChoices,
  changesOf,
  draftChampion,
  draftFrom,
  draftResult,
  setChampion,
  undoSwap,
  type CardsLeft,
  type DraftOutcome,
  type SideboardDraft,
} from "../sideboard-draft";
import { useMatchController } from "./match-context";
import { remoteOf, useRemoteRead } from "./online-remote-read";

const readSeries = (remote: RemoteMatchController) => remote.getSeries();

export interface SeriesControls {
  readonly series: ClientSeries | null;
  readonly canReady: boolean;
  readonly canUnready: boolean;
  readonly canConcede: boolean;
  /** Each returns false when nothing was sent. */
  ready(changes: SideboardChanges): boolean;
  unready(): boolean;
  concede(): boolean;
}

export function useSeries(): SeriesControls {
  const series = useRemoteRead<ClientSeries | null>(readSeries, null);
  const remote = remoteOf(useMatchController());
  return {
    series,
    canReady: series !== null && canSendReady(series),
    canUnready: series !== null && remote !== null && canWithdrawReady(series, remote.viewer),
    canConcede: series !== null && canConcedeSeries(series),
    ready: (changes) => remote?.sendSeriesReady(changes) ?? false,
    unready: () => remote?.sendSeriesUnready() ?? false,
    concede: () => remote?.concedeSeries() ?? false,
  };
}

/** How often the countdown is read again; it only renders when the second changes. */
const TICK_MS = 250;

/** Whole seconds until the next game starts by itself; null outside the window. */
export function useSeriesSecondsLeft(): number | null {
  const series = useRemoteRead<ClientSeries | null>(readSeries, null);
  const counting = series !== null && series.deadlineAt !== null;
  const subscribe = useCallback(
    (onTick: () => void) => {
      if (!counting) return () => {};
      const timer = setInterval(onTick, TICK_MS);
      return () => clearInterval(timer);
    },
    [counting],
  );
  const read = () => {
    const left = series === null ? null : seriesTimeLeft(series, Date.now());
    return left === null ? null : Math.ceil(left / 1000);
  };
  return useSyncExternalStore(subscribe, read, () => null);
}

export interface SideboardDraftControls {
  /** The list the swaps apply to: the previous game's. */
  readonly list: DeckList;
  readonly draft: SideboardDraft;
  readonly champion: string;
  readonly left: CardsLeft;
  /** Every card that can be the Chosen Champion now. */
  readonly champions: readonly string[];
  /** The next game's list, or why the draft cannot be sent yet. */
  readonly result: SideboardResult;
  /** Why the last swap or champion was refused. */
  readonly refusal: string | null;
  add(out: string, incoming: string): void;
  setChampion(name: string): void;
  undo(index: number): void;
  reset(): void;
  /** Ready with this draft. False when it cannot be sent. */
  send(): boolean;
}

interface Kept {
  /** Series and game: another window starts over. */
  readonly key: string;
  readonly draft: SideboardDraft;
  readonly refusal: string | null;
}

/** Null outside a window that allows sideboarding (ready alone is `useSeries`). */
export function useSideboardDraft(): SideboardDraftControls | null {
  const { series, ready } = useSeries();
  const [kept, setKept] = useState<Kept | null>(null);
  const view = series?.view;
  const open = view?.phase === "between" && view.between?.sideboarding === true;
  const deck = open ? view.deck : undefined;
  const list = open ? (view.previousDeck ?? deck) : undefined;
  // What was already sent, so a reconnect shows it again.
  const sent = useMemo(
    () =>
      list === undefined || deck === undefined || list === deck
        ? EMPTY_SIDEBOARD_DRAFT
        : draftFrom(list, deck),
    [list, deck],
  );
  const key = view === undefined ? "" : `${view.id}:${view.game}`;
  const current = kept?.key === key ? kept : null;
  const draft = current?.draft ?? sent;
  const champions = useMemo(
    () => (list === undefined ? [] : championChoices(list, draft)),
    [list, draft],
  );
  if (list === undefined) return null;

  const change = (apply: (from: SideboardDraft) => DraftOutcome) =>
    setKept((previous) => {
      const from = previous?.key === key ? previous.draft : sent;
      const outcome = apply(from);
      return outcome.ok
        ? { key, draft: outcome.draft, refusal: null }
        : { key, draft: from, refusal: outcome.reason };
    });
  const result = draftResult(list, draft);

  return {
    list,
    draft,
    champion: draftChampion(list, draft),
    left: cardsLeft(list, draft),
    champions,
    result,
    refusal: current?.refusal ?? null,
    add: (out, incoming) => change((from) => addSwap(list, from, out, incoming)),
    setChampion: (name) => change((from) => setChampion(list, from, name)),
    undo: (index) => change((from) => ({ ok: true, draft: undoSwap(list, from, index) })),
    reset: () => change(() => ({ ok: true, draft: EMPTY_SIDEBOARD_DRAFT })),
    send: () => result.ok && ready(changesOf(list, draft)),
  };
}
