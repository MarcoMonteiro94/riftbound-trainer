"use client";

/**
 * Busca de `/you` (#1311): números, depois partidas (#1113), cada um por si. O
 * que já está na tela fica enquanto o filtro novo carrega e quando a volta à
 * aba atualiza por baixo.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { isUnauthorizedError } from "@/lib/auth/client";
import {
  fetchLastMatch,
  fetchUserMatchDetail,
  fetchUserMatches,
  fetchUserStats,
  isAbortError,
  type UserMatchItem,
  type UserMatchPage,
  type UserStats,
  type YouFilters,
} from "./you-data";
import type { DetailState } from "./you-detail";
import { PAGE_SIZE } from "./you-text";

export type Slot<T> = { readonly data: T; readonly at: number } | { readonly failed: true };

interface Store {
  readonly stats: Readonly<Record<string, Slot<UserStats>>>;
  readonly lists: Readonly<Record<string, Slot<UserMatchPage>>>;
  readonly last?: Slot<UserMatchItem | null>;
}

const MAX_PAGE = 100;

const dataOf = <T>(slot: Slot<T> | undefined): T | undefined =>
  slot && "data" in slot ? slot.data : undefined;

/** A primeira página nova por cima do que já estava carregado. */
function merge(previous: UserMatchPage | undefined, fresh: UserMatchPage): UserMatchPage {
  const seen = new Set(fresh.items.map((item) => item.matchId));
  const older = previous?.items.filter((item) => !seen.has(item.matchId)) ?? [];
  return {
    items: [...fresh.items, ...older],
    nextCursor: older.length > 0 ? (previous?.nextCursor ?? null) : fresh.nextCursor,
  };
}

export function useYouData({
  filters,
  legend,
  enabled,
  online,
  onExpired,
}: {
  readonly filters: YouFilters;
  /** Nome canônico da Legend do filtro. */
  readonly legend: string | null;
  readonly enabled: boolean;
  readonly online: boolean;
  /** Estável: o setter do estado de sessão expirada. */
  readonly onExpired: (expired: boolean) => void;
}) {
  const { mode, season } = filters;
  const statsKey = `${mode}|${season}`;
  const listKey = `${statsKey}|${legend ?? ""}`;
  const [store, setStore] = useState<Store>({ stats: {}, lists: {} });
  const storeRef = useRef(store);
  const write = useCallback((change: (current: Store) => Store) => {
    storeRef.current = change(storeRef.current);
    setStore(storeRef.current);
  }, []);
  const [round, setRound] = useState(0);
  const done = useRef({ stats: "", list: "", last: -1 });
  const [shown, setShown] = useState<{ stats: string; list: string } | null>(null);
  const [more, setMore] = useState<{ key: string; state: "loading" | "error" } | null>(null);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const { signal } = controller;
    const filter = { mode, season, legend: "" };

    /** `null`: abortado ou sessão expirada. Falha não apaga o que já estava lá. */
    const settle = async <T>(
      request: () => Promise<T>,
      previous: Slot<T> | undefined,
    ): Promise<Slot<T> | null> => {
      try {
        const data = await request();
        return signal.aborted ? null : { data, at: Date.now() };
      } catch (error) {
        if (signal.aborted || isAbortError(error)) return null;
        if (isUnauthorizedError(error)) {
          onExpired(true);
          return null;
        }
        return previous && "data" in previous ? previous : { failed: true };
      }
    };
    // Sem internet, o que já está na tela fica; a volta da conexão busca de novo.
    const skip = <T>(slot: Slot<T> | undefined) => !online && dataOf(slot) !== undefined;

    const run = async () => {
      const statsStamp = `${statsKey}|${round}`;
      const previousStats = storeRef.current.stats[statsKey];
      if (done.current.stats !== statsStamp && !skip(previousStats)) {
        const slot = await settle(() => fetchUserStats(filter, signal), previousStats);
        if (slot === null) return;
        done.current.stats = statsStamp;
        write((current) => ({ ...current, stats: { ...current.stats, [statsKey]: slot } }));
      }

      const listStamp = `${listKey}|${round}`;
      const previousList = storeRef.current.lists[listKey];
      if (done.current.list !== listStamp && !skip(previousList)) {
        const loaded = dataOf(previousList)?.items.length ?? 0;
        const limit = Math.min(MAX_PAGE, Math.max(PAGE_SIZE, loaded));
        const slot = await settle(async () => {
          const fresh = await fetchUserMatches(filter, { legend, limit }, signal);
          return merge(dataOf(storeRef.current.lists[listKey]), fresh);
        }, previousList);
        if (slot === null) return;
        done.current.list = listStamp;
        write((current) => ({ ...current, lists: { ...current.lists, [listKey]: slot } }));
      }

      // Recorte sem Legend: a última partida diz qual mostrar (ou que nunca jogou).
      const empty = dataOf(storeRef.current.stats[statsKey])?.legends.length === 0;
      const previousLast = storeRef.current.last;
      if (empty && done.current.last !== round && !skip(previousLast)) {
        const slot = await settle(() => fetchLastMatch(signal), previousLast);
        if (slot === null) return;
        done.current.last = round;
        write((current) => ({ ...current, last: slot }));
      }
    };
    void run();
    return () => controller.abort();
  }, [enabled, legend, listKey, mode, online, onExpired, round, season, statsKey, write]);

  const retry = useCallback(() => {
    // Tela inteira de erro: volta ao esqueleto. Falha de uma parte só: ela fica até a resposta.
    const { stats, lists } = storeRef.current;
    if (dataOf(stats[statsKey]) === undefined && dataOf(lists[listKey]) === undefined) {
      write((current) => {
        const nextStats = { ...current.stats };
        const nextLists = { ...current.lists };
        delete nextStats[statsKey];
        delete nextLists[listKey];
        return { ...current, stats: nextStats, lists: nextLists };
      });
    }
    setRound((value) => value + 1);
  }, [listKey, statsKey, write]);

  useEffect(() => {
    const returned = () => {
      if (document.visibilityState === "visible") setRound((value) => value + 1);
    };
    document.addEventListener("visibilitychange", returned);
    window.addEventListener("online", retry);
    return () => {
      document.removeEventListener("visibilitychange", returned);
      window.removeEventListener("online", retry);
    };
  }, [retry]);

  const loadMore = useCallback(async () => {
    const page = dataOf(storeRef.current.lists[listKey]);
    if (!page?.nextCursor) return;
    setMore({ key: listKey, state: "loading" });
    try {
      const next = await fetchUserMatches(
        { mode, season },
        { legend, cursor: page.nextCursor, limit: PAGE_SIZE },
      );
      write((current) => {
        const loaded = dataOf(current.lists[listKey]) ?? page;
        const seen = new Set(loaded.items.map((item) => item.matchId));
        const items = [...loaded.items, ...next.items.filter((item) => !seen.has(item.matchId))];
        const slot = { data: { items, nextCursor: next.nextCursor }, at: Date.now() };
        return { ...current, lists: { ...current.lists, [listKey]: slot } };
      });
      setMore(null);
    } catch (error) {
      if (isUnauthorizedError(error)) onExpired(true);
      else setMore({ key: listKey, state: "error" });
    }
  }, [legend, listKey, mode, onExpired, season, write]);

  const statsNow = store.stats[statsKey];
  const listNow = store.lists[listKey];
  const needsLast = dataOf(statsNow)?.legends.length === 0;
  const complete =
    statsNow !== undefined && listNow !== undefined && (!needsLast || store.last !== undefined);
  if (complete && (shown?.stats !== statsKey || shown.list !== listKey)) {
    setShown({ stats: statsKey, list: listKey });
  }
  const ready = complete || shown !== null;

  return {
    stats: ready ? (statsNow ?? (shown ? store.stats[shown.stats] : undefined)) : undefined,
    list: ready ? (listNow ?? (shown ? store.lists[shown.list] : undefined)) : undefined,
    last: store.last,
    busy: { stats: statsNow === undefined, list: listNow === undefined },
    more: more?.key === listKey ? more.state : ("idle" as const),
    loadMore,
    retry,
  };
}

/** Detalhe de cada partida aberta, guardado enquanto a tela estiver montada. */
export function useMatchDetails(onExpired: (expired: boolean) => void) {
  const [details, setDetails] = useState<Readonly<Record<string, DetailState>>>({});
  const ref = useRef(details);
  const write = useCallback((matchId: string, state: DetailState) => {
    ref.current = { ...ref.current, [matchId]: state };
    setDetails(ref.current);
  }, []);
  const load = useCallback(
    async (matchId: string) => {
      const current = ref.current[matchId]?.status;
      if (current === "ok" || current === "loading") return;
      write(matchId, { status: "loading" });
      try {
        write(matchId, { status: "ok", data: await fetchUserMatchDetail(matchId) });
      } catch (error) {
        if (isUnauthorizedError(error)) onExpired(true);
        else write(matchId, { status: "error" });
      }
    },
    [onExpired, write],
  );
  return {
    load,
    state: (matchId: string): DetailState => details[matchId] ?? { status: "loading" },
  };
}
