"use client";

/**
 * Carrega um replay e mostra o estado certo (#1424): carregando (em partes, e
 * sair cancela), sem replay, falha de rede, ou o player. A partida online vem
 * da API; a de treino, do IndexedDB deste navegador.
 */

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowLeft, EyeOff, WifiOff } from "lucide-react";
import { readTrainingReplay } from "@/lib/offline/replays";
import { resolveSeatNames, type SeatNames } from "@/lib/sim/client/seat-names";
import type { Seat } from "@/lib/sim/engine";
import { replayDefinitions } from "@/lib/sim/replay/definitions";
import { frozenPlayback, readPackedReplay, type Playback } from "@/lib/sim/replay/frozen";
import { matchReplaySchema, type MatchReplay } from "@/lib/sim/replay/format";
import { buildReplayModel, type ReplayModel } from "@/lib/sim/replay/player-model";
import { replayFrame } from "@/lib/sim/replay/table";
import { loadReplayTimelineInParts } from "@/lib/sim/replay/timeline";
import matchStyles from "@/app/practice/match-table.module.css";
import { backLabel } from "./back-label";
import { ReplayPlayer } from "./replay-player";
import styles from "./replay.module.css";

export type ReplaySource =
  /** `from`: o assento de quem compartilhou o link (#1471). */
  | { readonly kind: "online"; readonly matchId: string; readonly from?: Seat }
  | { readonly kind: "training"; readonly id: string };

interface Ready {
  readonly timeline: Playback["timeline"];
  readonly frameAt: Playback["frameAt"];
  readonly model: ReplayModel;
  readonly names: SeatNames;
  readonly viewer: Seat;
  readonly spectator: boolean;
}

type Load =
  | { readonly status: "loading" }
  | { readonly status: "gone" | "failed" }
  | ({ readonly status: "ready" } & Ready);

interface Fetched {
  readonly replay: MatchReplay;
  readonly viewer: Seat;
  readonly spectator: boolean;
  /** Os passos guardados no fim da partida (#1440); `null` refaz pelas jogadas. */
  readonly frozen: Playback | null;
}

/** Replay still being written after a recent finish: poll while the screen stays open (#1425). */
const PREPARING_POLL_MS = 1_500;
const PREPARING_MAX_MS = 30_000;
const PREPARING_FRESH_MS = 120_000;

function abortError(signal: AbortSignal): unknown {
  return signal.reason ?? new DOMException("The operation was aborted.", "AbortError");
}

function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(abortError(signal));
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError(signal));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

async function fetchTrainingReplay(id: string): Promise<Fetched | null> {
  const replay = await readTrainingReplay(id);
  return replay === null ? null : { replay, viewer: "p1", spectator: false, frozen: null };
}

/** `null` quando não há replay; lança quando a rede ou o servidor falham. */
async function fetchOnlineReplay(
  matchId: string,
  from: Seat | undefined,
  signal: AbortSignal,
): Promise<Fetched | null> {
  const query = from ? `?from=${from}` : "";
  const response = await fetch(`/api/me/matches/${encodeURIComponent(matchId)}/replay${query}`, {
    cache: "no-store",
    signal,
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Replay request failed: ${response.status}`);
  const body = (await response.json()) as {
    viewerSeat?: Seat | null;
    spectator?: boolean;
    replay?: unknown;
    steps?: unknown;
  };
  // Um formato que este código não lê é o mesmo que não ter replay.
  const parsed = matchReplaySchema.safeParse(body.replay);
  if (!parsed.success) return null;
  const stored = readPackedReplay(body.steps);
  return {
    replay: parsed.data,
    viewer: body.viewerSeat ?? "p1",
    spectator: body.spectator === true,
    frozen: stored === null ? null : frozenPlayback(stored, parsed.data.players),
  };
}

interface MatchState {
  readonly hasReplay: boolean;
  /** finishedAt has fewer than 2 minutes compared with this response's Date header. */
  readonly fresh: boolean;
}

/**
 * The replay is written after the match finishes (#1364). A 404 on a match
 * finished under 2 minutes ago may just be that write in flight; the match
 * detail (participant-only) tells us whether it already exists and how old the
 * match is, using the server Date header rather than the device clock.
 */
async function fetchOnlineMatchState(
  matchId: string,
  signal: AbortSignal,
): Promise<MatchState | null> {
  const response = await fetch(`/api/me/matches/${encodeURIComponent(matchId)}`, {
    cache: "no-store",
    signal,
  });
  if (!response.ok) return null;
  let body: unknown;
  try {
    body = await response.json();
  } catch (error) {
    if (signal.aborted) throw error;
    return null;
  }
  if (body === null || typeof body !== "object") return null;
  const { hasReplay, finishedAt } = body as Record<string, unknown>;
  if (hasReplay === true) return { hasReplay: true, fresh: false };
  const finished = typeof finishedAt === "string" ? Date.parse(finishedAt) : Number.NaN;
  const served = Date.parse(response.headers.get("date") ?? "");
  const fresh =
    Number.isFinite(finished) && Number.isFinite(served) && served - finished < PREPARING_FRESH_MS;
  return { hasReplay: false, fresh };
}

async function fetchOnlineReplayWithWait(
  matchId: string,
  from: Seat | undefined,
  signal: AbortSignal,
): Promise<Fetched | null> {
  const first = await fetchOnlineReplay(matchId, from, signal);
  signal.throwIfAborted();
  if (first !== null) return first;

  const state = await fetchOnlineMatchState(matchId, signal);
  signal.throwIfAborted();
  if (state === null) return null;
  if (state.hasReplay) {
    // The row already exists (e.g. a read raced it): one immediate retry, no wait.
    return fetchOnlineReplay(matchId, from, signal);
  }
  if (!state.fresh) return null;

  const startedAt = Date.now();
  for (;;) {
    const remaining = PREPARING_MAX_MS - (Date.now() - startedAt);
    if (remaining <= 0) return null;
    await wait(Math.min(PREPARING_POLL_MS, remaining), signal);
    signal.throwIfAborted();
    if (Date.now() - startedAt >= PREPARING_MAX_MS) return null;
    const replay = await fetchOnlineReplay(matchId, from, signal);
    signal.throwIfAborted();
    if (replay !== null) return replay;
  }
}

async function loadReplay(source: ReplaySource, signal: AbortSignal): Promise<Load> {
  const fetched =
    source.kind === "training"
      ? await fetchTrainingReplay(source.id)
      : await fetchOnlineReplayWithWait(source.matchId, source.from, signal);
  signal.throwIfAborted();
  if (fetched === null) return { status: "gone" };
  const { replay, viewer, spectator, frozen } = fetched;
  const names = resolveSeatNames(replay.players);
  let playback = frozen;
  if (playback === null) {
    const defs = replayDefinitions(replay.config);
    const timeline = await loadReplayTimelineInParts(replay, { viewer, spectator, defs, signal });
    if (timeline.lastReliableStep === null) return { status: "gone" };
    playback = {
      timeline,
      frameAt: (step, openHands) =>
        replayFrame(timeline.stateAt(step), { replay, defs, names, viewer, openHands }),
    };
  }
  return {
    status: "ready",
    ...playback,
    model: buildReplayModel(
      playback.timeline,
      // Passos guardados são a partida inteira.
      frozen === null ? replay.intents.length + 1 : playback.timeline.steps.length,
    ),
    names,
    viewer,
    spectator,
  };
}

function Unavailable({
  kind,
  backHref,
  onRetry,
}: {
  readonly kind: "gone" | "failed";
  readonly backHref: string;
  readonly onRetry: () => void;
}) {
  const gone = kind === "gone";
  // Pelo link (#1471) quem lê pode não ter a partida no perfil.
  const shared = backHref === "/";
  return (
    <main className={styles.message} data-testid={`replay-${kind}`}>
      {gone ? <EyeOff size={36} aria-hidden="true" /> : <WifiOff size={36} aria-hidden="true" />}
      <h1>{gone ? "No replay for this match" : "Couldn't load the replay"}</h1>
      <p>
        {!gone
          ? "Check your connection and try again. The match itself is safe."
          : shared
            ? "The link may be wrong, or this match has no replay to watch."
            : "It may have been played before replays were saved, or a rule changed since. The result is still in your matches."}
      </p>
      <div className={styles.resultActions}>
        {gone ? null : (
          <button type="button" className={`${styles.button} ${styles.primary}`} onClick={onRetry}>
            Try again
          </button>
        )}
        <Link href={backHref} className={`${styles.button} ${gone ? styles.primary : ""}`}>
          {backLabel(backHref)}
        </Link>
      </div>
    </main>
  );
}

/** A mesa já no tamanho certo enquanto a linha do tempo é montada. */
function Loading({ backHref }: { readonly backHref: string }) {
  return (
    <main className={`${matchStyles.table} ${styles.screen}`} data-testid="replay-loading">
      <Link href={backHref} className={styles.back} aria-label={backLabel(backHref)}>
        <ArrowLeft size={20} aria-hidden="true" />
      </Link>
      <div className={`${styles.field} ${styles.skeleton}`}>
        <div className={styles.skeletonBoard} aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
        </div>
        <p className={styles.preparing} role="status">
          <i aria-hidden="true" />
          Preparing the replay…
        </p>
      </div>
      <div className={styles.barGround} aria-hidden="true" />
      <div className={styles.timelineArea}>
        <div className={styles.timeline} aria-hidden="true">
          <div className={styles.track} />
        </div>
      </div>
      <aside className={styles.panel} aria-label="Match log">
        <header className={styles.versus}>
          <Link href={backHref} className={styles.icon} aria-label={backLabel(backHref)}>
            <ArrowLeft size={20} aria-hidden="true" />
          </Link>
          <p>Match replay</p>
        </header>
      </aside>
    </main>
  );
}

export function ReplayScreen({
  source,
  backHref,
}: {
  readonly source: ReplaySource;
  readonly backHref: string;
}) {
  const id = source.kind === "online" ? source.matchId : source.id;
  const from = source.kind === "online" ? source.from : undefined;
  const [attempt, setAttempt] = useState(0);
  const key = `${source.kind}:${id}:${from ?? ""}:${attempt}`;
  const [result, setResult] = useState<{ key: string; load: Load } | null>(null);
  const load: Load = result?.key === key ? result.load : { status: "loading" };

  useEffect(() => {
    const controller = new AbortController();
    const wanted: ReplaySource =
      source.kind === "online" ? { kind: "online", matchId: id, from } : { kind: "training", id };
    loadReplay(wanted, controller.signal)
      .then((next) => setResult({ key, load: next }))
      .catch(() => {
        if (!controller.signal.aborted) setResult({ key, load: { status: "failed" } });
      });
    return () => controller.abort();
  }, [key, id, from, source.kind]);

  if (load.status === "loading") return <Loading backHref={backHref} />;
  if (load.status !== "ready") {
    return (
      <Unavailable
        kind={load.status}
        backHref={backHref}
        onRetry={() => setAttempt((n) => n + 1)}
      />
    );
  }
  const sharePath =
    source.kind === "online" ? `/replay/${encodeURIComponent(id)}?from=${load.viewer}` : undefined;
  return <ReplayPlayer key={key} {...load} backHref={backHref} sharePath={sharePath} />;
}
