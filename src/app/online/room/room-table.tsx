"use client";

/**
 * A sala com amigo na mesa do Play, antes da partida (#1303): o seu lado, o
 * amigo (ou o código para convidar) e um botão no meio. Mesmas peças e o mesmo
 * CSS do `/play`; a conexão fica em `online-room.tsx`.
 */

import Link from "next/link";
import { useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { LoaderCircle, TriangleAlert, Users, WifiOff } from "lucide-react";
import { CardImage } from "@/components/cards/CardImage";
import { DeckWindow } from "@/app/play/deck-window";
import type { PlayDeckView } from "@/app/play/play-decks";
import { deckProblem, formatName, onlineDeckKey } from "@/app/play/play-model";
import { cx, domainColor, MySide, RecordLinks, TableHeader } from "@/app/play/table-parts";
import styles from "@/app/play/play-screen.module.css";
import { cardbackAssetUrl, DEFAULT_SEAT_COSMETICS } from "@/lib/cosmetics";
import type { LegendLook } from "@/lib/sim/cards/legend-art";
import type { Seat } from "@/lib/sim/engine";
import type { RoomView } from "@/lib/sim/online";
import type { ConnectionStatus } from "@/lib/sim/online/connection";
import { CopyInviteButton } from "../copy-invite-button";
import { RoomShell } from "./room-shell";

export interface OnlineDeckError {
  readonly message: string;
  readonly issues: readonly { readonly code: string; readonly message: string }[];
}

export interface RoomTableProps {
  readonly code: string;
  /** `null` até o servidor responder. */
  readonly room: RoomView | null;
  readonly seat: Seat | null;
  readonly connection: ConnectionStatus;
  /** Decks que o servidor aceita (starters e salvos). */
  readonly decks: readonly PlayDeckView[];
  /** Chave (`starter:annie`, `saved:<id>`) do seu deck na sala. */
  readonly deckKey: string;
  readonly legends: Readonly<Record<string, LegendLook>>;
  readonly savedDecksUnavailable?: boolean;
  readonly betaAccess: boolean;
  /** "Cancel ready" enviado e ainda sem confirmação: já vale na tela. */
  readonly unreadyPending: boolean;
  readonly deckError: OnlineDeckError | null;
  readonly error: string | null;
  /** A sala foi aberta em outra aba, que ficou com o assento. */
  readonly replaced: boolean;
  readonly onSelectDeck: (deck: PlayDeckView) => void;
  readonly onReady: (ready: boolean) => void;
  readonly onLeave: () => void;
  readonly onUseHere: () => void;
}

const WIDE = "(min-width: 980px)";

function subscribeWide(onChange: () => void): () => void {
  if (typeof window.matchMedia !== "function") return () => {};
  const query = window.matchMedia(WIDE);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

const wideNow = () => typeof window.matchMedia !== "function" || window.matchMedia(WIDE).matches;

const subscribeNothing = () => () => {};

/** "Garen - Might of Demacia" → "Garen". */
const shortLegend = (name: string) => name.split(/ [-–] /)[0]!;

export function RoomTable({
  code,
  room,
  seat,
  connection,
  decks,
  deckKey,
  legends,
  savedDecksUnavailable = false,
  betaAccess,
  unreadyPending,
  deckError,
  error,
  replaced,
  onSelectDeck,
  onReady,
  onLeave,
  onUseHere,
}: RoomTableProps) {
  // Um botão só de cada (código, copiar, sair): a largura decide onde ele mora.
  const wide = useSyncExternalStore(subscribeWide, wideNow, () => true);
  const origin = useSyncExternalStore(
    subscribeNothing,
    () => window.location.origin,
    () => "",
  );
  const [picker, setPicker] = useState<HTMLElement | null>(null);

  const you = decks.find((deck) => onlineDeckKey(deck) === deckKey) ?? decks[0];
  const opponentSeat: Seat = seat === "p1" ? "p2" : "p1";
  const self = seat === null ? undefined : room?.seats[seat];
  const them = seat === null ? undefined : room?.seats[opponentSeat];
  const joined = room !== null && seat !== null;
  const host = room !== null && room.hostSeat === seat;
  const connected = connection === "connected";
  const selfReady = self?.ready === true && !unreadyPending;
  const friendReady = them?.ready === true;
  const friendGone = them?.connected === false;
  const starting = selfReady && friendReady && !friendGone;
  const problem = you === undefined ? null : deckProblem(you);
  const blocked = !connected || deckError !== null || problem !== null;
  const friendName = them?.name ?? "";
  // Antes do `welcome` a página não sabe o formato da sala.
  const format = room === null ? "" : formatName(room.bestOf);
  const friendLegend = them?.deck?.legend;
  const look = friendLegend === undefined ? undefined : legends[friendLegend];
  const undoNote = room?.practice === true && !host ? " Undo allowed." : "";

  const status = !joined
    ? "Connecting to the room…"
    : replaced
      ? "This room is open in another tab."
      : !connected
        ? "Connection lost. Reconnecting."
        : them === undefined
          ? "Waiting for a friend. Share the code or the invite link."
          : friendGone
            ? `${friendName} lost connection.`
            : starting
              ? "Starting match…"
              : selfReady
                ? `You’re ready. Starts when ${friendName} is ready.`
                : friendReady
                  ? `${friendName} is ready. The match starts when you’re both ready.`
                  : `${friendName} is here. The match starts when you’re both ready.`;

  const go = (
    variant: "primary" | "secondary",
    testId: string,
    label: ReactNode,
    extra: {
      readonly onClick?: () => void;
      readonly disabled?: boolean;
      readonly busy?: boolean;
    } = {},
  ) => (
    <button
      type="button"
      className={cx("btn", variant === "primary" ? "btn-primary" : "btn-secondary", styles.go)}
      data-testid={testId}
      disabled={extra.disabled}
      aria-disabled={extra.busy || undefined}
      aria-busy={extra.busy || undefined}
      onClick={extra.onClick}
    >
      {label}
    </button>
  );
  const spinner = (text: string) => (
    <>
      <LoaderCircle className={styles.spin} aria-hidden="true" size={18} />
      {text}
    </>
  );
  const button = !joined
    ? go("primary", "room-connecting", spinner("Connecting"), { busy: true })
    : replaced
      ? go("primary", "room-use-here", "Use it here", { onClick: onUseHere })
      : them === undefined
        ? go("primary", "room-waiting", "Waiting for friend", { disabled: true })
        : friendGone
          ? go("primary", "room-waiting", "Waiting for them", { disabled: true })
          : starting
            ? go("primary", "room-starting", spinner("Opening the table"), { busy: true })
            : selfReady
              ? go("secondary", "online-unready", "Cancel ready", {
                  onClick: () => onReady(false),
                })
              : go("primary", "online-ready", "I’m ready", {
                  onClick: () => onReady(true),
                  disabled: blocked,
                });

  const title = !joined
    ? null
    : replaced
      ? "Playing elsewhere"
      : them === undefined
        ? null
        : friendGone
          ? "Hold on"
          : selfReady
            ? "You’re ready"
            : !host
              ? "You’re in the room"
              : friendReady
                ? "Your friend is ready"
                : "Your friend is here";
  const under =
    !joined || replaced || them === undefined
      ? null
      : problem !== null
        ? "Change your deck to get ready."
        : friendGone
          ? `${friendName} can come back with the same link.`
          : selfReady
            ? `Starts when ${friendName} is ready.`
            : "The match starts when you’re both ready.";

  const invite = (
    <>
      <p className={cx("mono", styles.roomCode)} data-testid="online-room-code">
        {code}
      </p>
      <CopyInviteButton url={`${origin}/online/room/${code}`} variant="table" />
    </>
  );
  const waiting = joined && !replaced && them === undefined;

  const leave = joined ? (
    <button type="button" className="btn btn-ghost" data-testid="online-leave" onClick={onLeave}>
      {replaced ? "Back to Play" : host ? "Close room" : "Leave room"}
    </button>
  ) : (
    <Link href="/online?view=room" className="btn btn-ghost">
      Cancel
    </Link>
  );

  const opponentName = !joined
    ? "Connecting"
    : replaced
      ? "Your room"
      : them === undefined
        ? wide
          ? "Empty seat"
          : "Send this code"
        : friendName;
  const opponentNote: ReactNode = !joined ? (
    "One moment."
  ) : replaced ? (
    <>
      Code <span className="mono">{code}</span>
    </>
  ) : them === undefined ? (
    "They show up here when they open the link."
  ) : friendGone ? (
    <span
      className={cx(styles.wn, styles.lost)}
      data-testid="presence-notice"
      data-state="opponent-disconnected"
    >
      <WifiOff aria-hidden="true" size={15} />
      {friendName} lost connection.
    </span>
  ) : friendLegend === undefined ? (
    `Choosing a deck.${undoNote}`
  ) : (
    `${shortLegend(friendLegend)}. ${friendReady ? "Ready" : "Not ready yet"}.${undoNote}`
  );

  const notice = replaced ? (
    <div
      className={cx(styles.notice, styles.warn)}
      role="status"
      data-testid="play-notice"
      data-kind="other-tab"
    >
      <TriangleAlert aria-hidden="true" size={18} />
      <p>This room is open in another tab.</p>
    </div>
  ) : !connected && (joined || connection === "reconnecting") ? (
    <div
      className={cx(styles.notice, styles.warn)}
      role="status"
      data-testid="online-connection-banner"
      data-connection={connection}
    >
      <WifiOff aria-hidden="true" size={18} />
      <p>
        {joined
          ? "Connection lost. Reconnecting."
          : "Couldn’t reach the game server. Reconnecting."}
      </p>
    </div>
  ) : deckError !== null ? (
    <div className={cx(styles.notice, styles.warn)} role="alert" data-testid="online-deck-error">
      <TriangleAlert aria-hidden="true" size={18} />
      <p>{[deckError.message, ...deckError.issues.map((issue) => issue.message)].join(" ")}</p>
    </div>
  ) : error !== null ? (
    <div className={cx(styles.notice, styles.warn)} role="alert" data-testid="online-lobby-error">
      <Users aria-hidden="true" size={18} />
      <p>{error}</p>
    </div>
  ) : null;

  return (
    <RoomShell>
      <main
        className={styles.page}
        data-testid={joined ? "online-lobby" : "online-room-loading"}
        data-mode="friend"
        data-practice={room?.practice}
        data-seed={room?.seed}
        aria-busy={joined ? undefined : true}
      >
        <p
          className={styles.sr}
          role="status"
          aria-live="polite"
          data-testid="online-lobby-status"
          data-self-ready={selfReady}
          data-opponent-ready={friendReady}
        >
          {status}
        </p>
        <div className={styles.screen} data-notice={notice === null ? undefined : "true"}>
          <TableHeader tab="friend" disabled />
          {notice}
          <section
            className={cx("panel", styles.table)}
            style={
              {
                "--y": domainColor(you),
                "--o": look?.domain
                  ? `var(--color-domain-${look.domain})`
                  : "var(--color-border-hover)",
              } as CSSProperties
            }
            aria-label="Match setup"
            data-testid="prematch"
            data-phase="room"
          >
            {you === undefined ? (
              <div className={cx(styles.side, styles.me)} />
            ) : (
              <MySide
                deck={you}
                kicker={selfReady ? "You, ready" : "You"}
                canChange={joined && connected && !selfReady && !replaced}
                onChange={setPicker}
                testId={seat === null ? "play-you" : `online-seat-${seat}`}
                data={{
                  "data-you": "true",
                  "data-ready": String(selfReady),
                  "data-connected": String(connected),
                }}
                extra={self === undefined ? null : <span className={styles.sr}>{self.name}</span>}
              />
            )}

            <div className={styles.mid}>
              <div className={styles.above}>
                {title !== null ? (
                  <p className={cx(styles.midTitle, styles.deskOnly)}>{title}</p>
                ) : waiting && wide ? (
                  <>
                    <p className={styles.note}>{format}. Send this code to your friend.</p>
                    {invite}
                  </>
                ) : null}
              </div>
              {button}
              <div className={styles.below}>
                {under === null ? null : (
                  <p className={cx(styles.note, styles.deskOnly)}>{under}</p>
                )}
                {wide ? leave : null}
              </div>
            </div>

            <div
              className={cx(styles.side, styles.op)}
              data-testid={joined ? `online-seat-${opponentSeat}` : "play-opponent"}
              data-ready={friendReady}
              data-connected={them !== undefined && !friendGone}
            >
              {look?.art !== undefined && !replaced ? (
                <div className={cx(styles.art, friendGone ? styles.gone : styles.flip)}>
                  <CardImage src={look.art} sizes="220px" frameClassName={styles.frame} />
                </div>
              ) : (
                <div className={cx(styles.art, styles.cardBack, !replaced && styles.seek)}>
                  <span
                    style={{
                      backgroundImage: `url(${cardbackAssetUrl(DEFAULT_SEAT_COSMETICS.cardback)})`,
                    }}
                  />
                </div>
              )}
              <div className={styles.text}>
                {waiting && !wide ? (
                  <>
                    <p className={styles.note}>{format}</p>
                    <h2>{opponentName}</h2>
                    {invite}
                  </>
                ) : (
                  <>
                    {wide ? (
                      <p className={styles.who}>
                        {them === undefined || replaced
                          ? "Friend"
                          : `Friend, ${format.toLowerCase()}`}
                      </p>
                    ) : them !== undefined && !replaced ? (
                      <p className={styles.note}>Your friend, {format.toLowerCase()}</p>
                    ) : null}
                    <h2>{opponentName}</h2>
                    <p className={styles.note}>{opponentNote}</p>
                  </>
                )}
              </div>
            </div>
          </section>

          <div className={styles.links}>
            {wide ? <RecordLinks betaAccess={betaAccess} tutorial="done" /> : leave}
          </div>
        </div>

        {picker !== null && you !== undefined ? (
          <DeckWindow
            title="Choose your deck"
            decks={decks}
            selected={you.id}
            opponent
            surprise={false}
            onlineOnly
            savedDecksUnavailable={savedDecksUnavailable}
            returnFocus={picker}
            onClose={() => setPicker(null)}
            onPick={(id) => {
              setPicker(null);
              const deck = decks.find((candidate) => candidate.id === id);
              if (deck !== undefined) onSelectDeck(deck);
            }}
          />
        ) : null}
      </main>
    </RoomShell>
  );
}
