"use client";

/**
 * Lista ao vivo do admin (#1362): busca a API a cada poucos segundos, para as
 * mesas entrarem e saírem sem recarregar. Este arquivo vai no JavaScript
 * público, então não nomeia o que lista: título e rota chegam como props.
 */
import { Eye, User } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { useIsOnline } from "@/components/offline/OfflineProvider";
import { redirectToLogin } from "@/lib/auth/client";
import {
  liveMatchesSchema,
  type FinishedMatch,
  type LiveMatchesPayload,
  type LiveTable,
} from "@/lib/live-matches";
import type { LegendArt } from "@/lib/sim/cards/legend-art";
import { agoLabel, clockLabel, durationLabel, turnLabel } from "./live-matches-text";
import styles from "./live-matches.module.css";

export const POLL_MS = 4_000;
/** Com placar pendente, a próxima leitura vem logo. */
const PENDING_POLL_MS = 1_000;

interface Loaded {
  readonly data: LiveMatchesPayload;
  readonly at: number;
}

export interface LiveMatchesScreenProps {
  readonly title: string;
  readonly endpoint: string;
  readonly art: LegendArt;
}

export function LiveMatchesScreen({ title, endpoint, art }: LiveMatchesScreenProps) {
  const online = useIsOnline();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!online) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      let wait = POLL_MS;
      try {
        const response = await fetch(endpoint, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (response.status === 401) {
          redirectToLogin();
          return;
        }
        if (!response.ok) throw new Error("request failed");
        const data = liveMatchesSchema.parse(await response.json());
        if (data.live.some((table) => table.progress === "pending")) wait = PENDING_POLL_MS;
        setLoaded({ data, at: Date.now() });
        setFailed(false);
      } catch {
        if (controller.signal.aborted) return;
        setFailed(true);
      }
      // Agenda depois da resposta: uma leitura lenta nunca se sobrepõe à próxima.
      if (!controller.signal.aborted) timer = setTimeout(load, wait);
    };
    void load();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [attempt, endpoint, online]);

  const retry = () => {
    setFailed(false);
    setAttempt((value) => value + 1);
  };
  const state = loaded ? "ready" : !online ? "offline" : failed ? "error" : "loading";

  return (
    <div data-testid="live-matches" data-state={state}>
      <header className={styles.head}>
        <h1>{title}</h1>
        <p>Tables being played now and the last matches that finished.</p>
      </header>
      {loaded && (!online || failed) ? (
        <p className={styles.banner} role="status" data-testid="live-stale">
          {online ? "Couldn’t refresh." : "You’re offline."} This list is from{" "}
          {clockLabel(loaded.at)}.
        </p>
      ) : null}
      {state === "loading" ? <Skeleton /> : null}
      {state === "offline" ? (
        <Message title="You’re offline" testId="live-offline">
          The list loads when the connection is back.
        </Message>
      ) : null}
      {state === "error" ? (
        <Message
          alert
          title="Couldn’t load the matches"
          testId="live-error"
          action={
            <button type="button" className="btn btn-secondary" onClick={retry}>
              Try again
            </button>
          }
        >
          The server didn’t answer.
        </Message>
      ) : null}
      {loaded ? <Lists {...loaded} art={art} /> : null}
    </div>
  );
}

function Lists({ data, at, art }: Loaded & { readonly art: LegendArt }) {
  if (data.live.length === 0 && data.recent.length === 0) {
    return (
      <Message title="No matches yet" testId="live-empty">
        The first table shows up here on its own.
      </Message>
    );
  }
  return (
    <>
      <section aria-labelledby="live-now">
        <h2 id="live-now" className={styles.section}>
          Live now
        </h2>
        {data.live.length === 0 ? (
          <p className={`panel ${styles.none}`} data-testid="live-none">
            No tables right now. The next one shows up here on its own.
          </p>
        ) : (
          <ul className={`panel ${styles.list}`}>
            {data.live.map((table) => (
              <LiveRow key={table.code} table={table} now={at} art={art} />
            ))}
          </ul>
        )}
      </section>
      {data.recent.length > 0 ? (
        <section aria-labelledby="recent-matches">
          <h2 id="recent-matches" className={styles.section}>
            Recent matches
          </h2>
          <ul className={`panel ${styles.list}`}>
            {data.recent.map((match) => (
              <RecentRow key={match.matchId} match={match} now={at} art={art} />
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

const modeChip = (mode: "casual" | "ranked") =>
  mode === "ranked" ? (
    <span className="chip chip-gold">Ranked</span>
  ) : (
    <span className="chip chip-muted">Casual</span>
  );

function Thumb({ legend, art }: { readonly legend: string | null; readonly art: LegendArt }) {
  const src = legend === null ? undefined : art[legend];
  return (
    <span className={styles.thumb}>
      {src === undefined ? (
        <User aria-hidden="true" size={14} strokeWidth={1.8} />
      ) : (
        <Image src={src} alt="" fill sizes="96px" quality={90} />
      )}
    </span>
  );
}

function Player({
  nick,
  legend,
  score,
  won = false,
  art,
}: {
  readonly nick: string;
  readonly legend: string | null;
  readonly score: number | null;
  readonly won?: boolean;
  readonly art: LegendArt;
}) {
  return (
    <span className={styles.player}>
      <Thumb legend={legend} art={art} />
      <span className={styles.who}>
        <span className={styles.nickLine}>
          <b title={nick}>{nick}</b>
          {won ? <span className="chip chip-ok">Won</span> : null}
        </span>
        <small>{legend ?? "Unknown Legend"}</small>
      </span>
      <span className={styles.score}>
        <span className={styles.sr}>Points: </span>
        {score ?? "–"}
      </span>
    </span>
  );
}

function LiveRow({
  table,
  now,
  art,
}: {
  readonly table: LiveTable;
  readonly now: number;
  readonly art: LegendArt;
}) {
  const { p1, p2 } = table.players;
  const score = table.progress === "pending" ? null : (table.progress?.score ?? null);
  return (
    <li className={styles.row} data-testid="live-table" data-code={table.code}>
      <span className={styles.players}>
        <Player {...p1} score={score?.p1 ?? null} art={art} />
        <Player {...p2} score={score?.p2 ?? null} art={art} />
      </span>
      <span className={styles.meta}>
        <span>
          {modeChip(table.mode)}
          <b>{turnLabel(table.progress)}</b>
        </span>
        <small>Started {agoLabel(table.startedAt, now)}</small>
      </span>
      <Link
        href={`/online/watch/${table.code}`}
        className={`btn btn-secondary ${styles.watch}`}
        aria-label={`Watch ${p1.nick} vs ${p2.nick}`}
      >
        <Eye aria-hidden="true" size={15} strokeWidth={1.8} />
        Watch
      </Link>
    </li>
  );
}

function RecentRow({
  match,
  now,
  art,
}: {
  readonly match: FinishedMatch;
  readonly now: number;
  readonly art: LegendArt;
}) {
  const { p1, p2 } = match.players;
  return (
    <li className={`${styles.row} ${styles.recent}`} data-testid="recent-match">
      <span className={styles.players}>
        <Player {...p1} score={match.score?.p1 ?? null} won={match.winner === "p1"} art={art} />
        <Player {...p2} score={match.score?.p2 ?? null} won={match.winner === "p2"} art={art} />
      </span>
      <span className={styles.meta}>
        <span>
          {modeChip(match.mode)}
          <b>{match.endReason === "concede" ? "Concede" : "Victory"}</b>
        </span>
        <small>
          {match.turns === null ? "" : `${match.turns} turns · `}
          {durationLabel(match.durationMs)} · {agoLabel(match.finishedAt, now)}
        </small>
      </span>
    </li>
  );
}

function Message({
  title,
  children,
  action,
  testId,
  alert = false,
}: {
  readonly title: string;
  readonly children: ReactNode;
  readonly action?: ReactNode;
  readonly testId: string;
  readonly alert?: boolean;
}) {
  return (
    <div
      className={`panel ${styles.message}`}
      role={alert ? "alert" : "status"}
      data-testid={testId}
    >
      <h2>{title}</h2>
      <p>{children}</p>
      {action}
    </div>
  );
}

const bone = (width: string, height: number) => (
  <span className={styles.bone} style={{ width, height }} />
);

/** Mesmas caixas das linhas prontas, para a troca não fazer a página pular. */
function Skeleton() {
  return (
    <div role="status" aria-label="Loading matches" aria-busy="true" data-testid="live-loading">
      <h2 className={styles.section} aria-hidden="true">
        Live now
      </h2>
      <ul className={`panel ${styles.list}`} aria-hidden="true">
        {[0, 1, 2].map((index) => (
          <li key={index} className={styles.row}>
            <span className={styles.players}>
              {[0, 1].map((seat) => (
                <span key={seat} className={styles.player}>
                  {bone("34px", 42)}
                  <span className={styles.who}>
                    {bone("96px", 14)}
                    {bone("140px", 12)}
                  </span>
                  {bone("14px", 20)}
                </span>
              ))}
            </span>
            <span className={styles.meta}>
              {bone("120px", 24)}
              {bone("90px", 16)}
            </span>
            {bone("100%", 44)}
          </li>
        ))}
      </ul>
    </div>
  );
}
