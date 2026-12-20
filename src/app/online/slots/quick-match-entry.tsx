"use client";

/**
 * Entrada de Quick match no hub online (F7 I8b): o jogador escolhe o deck
 * (starters + salvos legais, default Annie), abre a fila, mostra espera e
 * cancelar, exibe erros do servidor e navega para a sala quando pareado.
 */

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useIsOnline } from "@/components/offline/OfflineProvider";
import {
  connectQuickMatch,
  queueJoinMessage,
  type QuickMatchClient,
} from "@/lib/sim/client/online/extensions/queue";
import type { MatchMode } from "@/lib/sim/online";
import { deckChoiceOf, deckOptionKey, type OnlineDeckOption } from "../online-decks";
import {
  onlineWsUrl,
  readOnlineAuthToken,
  readOnlineName,
  writeOnlineSession,
} from "../online-session";
import styles from "../online.module.css";

type Phase = "idle" | "waiting" | "cancelling" | "error";

const DEFAULT_DECK_KEY = "starter:annie";

export interface QuickMatchEntryProps {
  readonly decks?: readonly OnlineDeckOption[];
  /** Matchmaking mode; casual keeps the backward-compatible Quick match message. */
  readonly mode?: MatchMode;
}

export function QuickMatchEntry({ decks = [], mode = "casual" }: QuickMatchEntryProps) {
  const router = useRouter();
  const online = useIsOnline();
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);
  const [selectedDeck, setSelectedDeck] = useState(DEFAULT_DECK_KEY);
  const clientRef = useRef<QuickMatchClient | null>(null);

  const selectedOption =
    decks.find((option) => deckOptionKey(option) === selectedDeck) ??
    decks.find((option) => option.kind === "starter" && option.id === "annie") ??
    decks[0];

  const dispose = () => {
    clientRef.current?.dispose();
    clientRef.current = null;
  };

  useEffect(() => {
    return () => {
      dispose();
    };
  }, []);

  const start = () => {
    if (!online) {
      setError("You're offline. Quick match needs a connection.");
      return;
    }
    dispose();
    setError(null);
    setPhase("waiting");
    const name = readOnlineName();
    const deck = selectedOption === undefined ? undefined : deckChoiceOf(selectedOption);
    const authToken = readOnlineAuthToken();
    const joinMessage = queueJoinMessage({
      mode,
      ...(name === undefined ? {} : { name }),
      ...(deck === undefined ? {} : { deck }),
      ...(authToken === undefined ? {} : { authToken }),
    });
    try {
      const client = connectQuickMatch({
        url: onlineWsUrl(),
        onStatus(status) {
          if (clientRef.current !== client) return;
          if (status === "connected") {
            if (!client.send(joinMessage)) {
              dispose();
              setPhase("error");
              setError("Could not reach the game server.");
            }
          } else if (status === "closed") {
            dispose();
            setPhase("error");
            setError("Lost the connection to the game server.");
          }
        },
        onQueue(message) {
          if (clientRef.current !== client) return;
          if (
            message.state === "matched" &&
            message.roomCode !== undefined &&
            message.seat !== undefined &&
            message.token !== undefined
          ) {
            const { roomCode, seat, token } = message;
            dispose();
            writeOnlineSession(roomCode, token, seat);
            setPhase("idle");
            router.push(`/online/room/${roomCode}`);
          } else if (message.state === "cancelled") {
            dispose();
            setPhase("idle");
          } else if (message.state === "waiting") {
            setPhase((current) => (current === "cancelling" ? current : "waiting"));
          }
        },
        onError(message) {
          if (clientRef.current !== client) return;
          dispose();
          setPhase("error");
          setError(message.message);
        },
      });
      clientRef.current = client;
    } catch {
      setPhase("error");
      setError("Could not reach the game server.");
    }
  };

  const cancel = () => {
    const client = clientRef.current;
    if (client === null) return;
    if (!client.cancel()) {
      dispose();
      setPhase("idle");
      return;
    }
    setPhase("cancelling");
  };

  const waiting = phase === "waiting" || phase === "cancelling";

  return (
    <div className={styles.quickMatch} data-mode={mode}>
      {decks.length > 0 ? (
        <label className={`${styles.field} ${styles.quickDeck}`}>
          <span className={styles.label}>Your deck</span>
          <select
            className={`${styles.input} ${styles.select}`}
            data-testid="quick-match-deck"
            value={selectedOption === undefined ? "" : deckOptionKey(selectedOption)}
            disabled={waiting || !online}
            onChange={(event) => setSelectedDeck(event.target.value)}
          >
            {decks.map((option) => (
              <option key={deckOptionKey(option)} value={deckOptionKey(option)}>
                {option.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <div className={styles.quickActions}>
        {waiting ? (
          <>
            <p className={styles.status} role="status" data-testid="quick-match-waiting">
              {phase === "cancelling" ? "Cancelling…" : "Searching for an opponent…"}
            </p>
            <button
              type="button"
              className={styles.secondary}
              data-testid="quick-match-cancel"
              disabled={phase === "cancelling"}
              onClick={cancel}
            >
              {phase === "cancelling" ? "Cancelling…" : "Cancel"}
            </button>
          </>
        ) : (
          <button
            type="button"
            className={styles.secondary}
            data-testid="quick-match"
            disabled={!online}
            aria-disabled={!online}
            onClick={start}
          >
            Quick match
          </button>
        )}
      </div>
      {phase === "error" && error !== null ? (
        <p className={styles.error} role="alert" data-testid="quick-match-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}
