"use client";

/**
 * Melhor de 3 (#1488), sem nada de visual: a série, o relógio da janela entre
 * jogos e o rascunho das trocas do sideboard, para qualquer das telas.
 */

import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import type { SideboardChanges } from "@/lib/sim/cards";
import type { RemoteMatchController } from "../online-controller";
import {
  canConcedeSeries,
  canSendReady,
  canWithdrawReady,
  seriesTimeLeft,
  type ClientSeries,
} from "../online/series-state";
import { changesOf, draftOf, draftResult, sameDraft } from "../sideboard-draft";
import { useMatchController } from "./match-context";
import { remoteOf, useRemoteRead } from "./online-remote-read";
import { useLooseSideboard, type LooseSideboard } from "./sideboard";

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

export interface SideboardDraftControls extends LooseSideboard {
  /** This seat's ready, as the server knows it. */
  readonly ready: boolean;
  /** Ready with this draft. False when it cannot be sent. */
  send(): boolean;
}

/** The last complete deck goes by itself this long before the window closes. */
export const SIDEBOARD_AUTO_SEND_SECONDS = 3;

/** Null outside a window that allows sideboarding (ready alone is `useSeries`). */
export function useSideboardDraft(): SideboardDraftControls | null {
  const { series, ready } = useSeries();
  const secondsLeft = useSeriesSecondsLeft();
  const remote = remoteOf(useMatchController());
  const view = series?.view;
  const open = view?.phase === "between" && view.between?.sideboarding === true;
  const deck = open ? view.deck : undefined;
  const isReady = open && remote !== null && view.between?.ready[remote.viewer] === true;
  const loose = useLooseSideboard(
    open ? (view.previousDeck ?? deck) : undefined,
    deck,
    view === undefined ? "" : `${view.id}:${view.game}`,
    isReady,
  );

  // A closing window keeps what the server has: send the last complete deck
  // first, if it is not that one already. Tried again every second until ready.
  const closing =
    !isReady && secondsLeft !== null && secondsLeft <= SIDEBOARD_AUTO_SEND_SECONDS && open;
  const sendLast = () => {
    if (loose === null || deck === undefined) return;
    if (sameDraft(loose.lastComplete, draftOf(deck))) return;
    if (ready(changesOf(loose.list, loose.lastComplete))) loose.restore(loose.lastComplete);
  };
  const sendLastRef = useRef(sendLast);
  useEffect(() => {
    sendLastRef.current = sendLast;
  });
  useEffect(() => {
    if (closing) sendLastRef.current();
  }, [closing, secondsLeft]);

  if (loose === null) return null;
  return {
    ...loose,
    ready: isReady,
    send: () =>
      draftResult(loose.list, loose.draft).ok && ready(changesOf(loose.list, loose.draft)),
  };
}
