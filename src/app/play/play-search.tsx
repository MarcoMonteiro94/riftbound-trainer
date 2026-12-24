/**
 * As peças da busca na mesa (#1302): os textos de cada situação, o aviso de uma
 * linha e o anúncio para leitor de tela. Nenhum texto diz quem é o oponente.
 */

import { Clock, RefreshCw, TriangleAlert, Users, WifiOff, X } from "lucide-react";
import type { ReactNode } from "react";
import { formatName } from "./play-model";
import {
  ENTER_SECONDS,
  elapsedSeconds,
  formatElapsed,
  isQuiet,
  remainingSeconds,
  type Search,
  type SearchNotice,
} from "./search-model";
import styles from "./play-screen.module.css";

const MODE_LABELS = { casual: "Casual", ranked: "Ranked" } as const;

export interface SearchView {
  /** Linha pequena acima do nome, no desktop. */
  readonly kicker: string;
  readonly name: string;
  readonly note: ReactNode;
  /** Título do meio da mesa, no desktop. */
  readonly title: string;
  /** "Casual, best of 3" na partida encontrada (#1488); `null` fora dela. */
  readonly format: string | null;
  /** Relógio da fila ou contagem da partida encontrada. */
  readonly clock: string | null;
  readonly clockLabel: string;
  /** Relógio ou contagem parados. */
  readonly stopped: boolean;
  readonly quiet: boolean;
  /** O que o leitor de tela ouve; muda só quando a situação muda. */
  readonly announcement: string;
}

const lost = (text: string) => (
  <span className={styles.wn}>
    <WifiOff aria-hidden="true" size={15} />
    {text}
  </span>
);

export function searchView(search: Search, now: number): SearchView | null {
  if (search.phase === "idle") return null;
  const mode = MODE_LABELS[search.mode];
  const format = `${mode}, ${formatName(search.bestOf).toLowerCase()}`;
  if (search.phase === "found") {
    const { name, legend, points } = search.opponent;
    const seconds = remainingSeconds(search, now);
    return {
      kicker: "Opponent",
      format,
      name,
      note: search.connected
        ? [legend?.split(" - ")[0], points?.toLocaleString("en-US")].filter(Boolean).join(", ")
        : lost("Lost connection"),
      title: "Match found",
      clock: String(seconds),
      clockLabel: `Entering in ${seconds} seconds`,
      stopped: !search.connected,
      quiet: false,
      announcement: search.connected
        ? `Match found. ${mode} match against ${name}. Entering in ${ENTER_SECONDS} seconds.`
        : `${name} lost connection. Waiting for them.`,
    };
  }
  const elapsed = formatElapsed(elapsedSeconds(search, now));
  const clockLabel = `Elapsed ${elapsed}${search.paused ? ", paused" : ""}`;
  const base = { kicker: format, format: null, clockLabel, quiet: false, stopped: search.paused };
  const searching = `Searching for a ${mode} opponent…`;
  if (!search.joined) {
    return {
      ...base,
      name: "Connecting",
      note: "One moment.",
      title: "",
      clock: null,
      announcement: searching,
    };
  }
  if (search.paused) {
    return {
      ...base,
      name: "Connection lost",
      note: "Reconnecting. Your search is paused.",
      title: "Search paused",
      clock: elapsed,
      announcement: "Connection lost. Reconnecting. Your search is paused.",
    };
  }
  const quiet = isQuiet(search, now);
  const near =
    search.rating === undefined
      ? "Near your points"
      : `Near ${search.rating.toLocaleString("en-US")} points`;
  return {
    ...base,
    // Espaço inquebrável: a coluna é estreita e "someone" ficaria sozinho na linha.
    name: quiet ? "Quiet right now" : "Looking for\u00a0someone",
    note: quiet
      ? "You keep your place while you wait."
      : search.mode === "casual"
        ? "Usually under a minute."
        : `${near}. Usually under 2 min.`,
    title: "Searching",
    clock: elapsed,
    quiet,
    announcement: quiet ? "Quiet right now. You keep your place while you wait." : searching,
  };
}

/** Avisos que o jogador não fecha: a ação deles é o próprio botão da mesa. */
const STICKY: ReadonlySet<SearchNotice["kind"]> = new Set(["newver"]);
const WARNINGS: ReadonlySet<SearchNotice["kind"]> = new Set([
  "noserver",
  "rate",
  "newver",
  "server",
]);

const ICONS = {
  noserver: TriangleAlert,
  rate: Clock,
  newver: RefreshCw,
  server: TriangleAlert,
  left: Users,
  "room-closed": Users,
  "opponent-left": Users,
} as const;

function noticeText(notice: SearchNotice): ReactNode {
  switch (notice.kind) {
    case "noserver":
      return "Couldn’t reach the game server. Your deck and mode are kept.";
    case "rate":
      return "Too many tries. Wait a few seconds.";
    case "newver":
      return "There’s a new version of the game.";
    case "server":
      return notice.message;
    case "left":
      return (
        <>
          <b>{notice.name ?? "Your opponent"}</b> left before the start. Searching again.
        </>
      );
    case "room-closed":
      return "The host closed the room.";
    case "opponent-left":
      return "Your opponent left before the match started.";
  }
}

export function SearchNoticeBar({
  notice,
  onDismiss,
}: {
  readonly notice: SearchNotice;
  readonly onDismiss: () => void;
}) {
  const Icon = ICONS[notice.kind];
  const warn = WARNINGS.has(notice.kind);
  return (
    <div
      className={`${styles.notice} ${warn ? styles.warn : styles.info}`}
      role={notice.kind === "noserver" || notice.kind === "server" ? "alert" : "status"}
      data-testid="play-notice"
      data-kind={notice.kind}
    >
      <Icon aria-hidden="true" size={18} />
      <p>{noticeText(notice)}</p>
      {STICKY.has(notice.kind) ? null : (
        <button type="button" className="btn-icon" aria-label="Dismiss" onClick={onDismiss}>
          <X aria-hidden="true" size={18} />
        </button>
      )}
    </div>
  );
}
