"use client";

/**
 * Entrada de Quick match no hub online (F7 I8b): abre a fila, mostra espera e
 * cancelar, exibe erros do servidor e navega para a sala quando pareado.
 */

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { connectQuickMatch, type QuickMatchClient } from "@/lib/sim/client/online/extensions/queue";
import { PROTOCOL_VERSION } from "@/lib/sim/online";
import { onlineWsUrl, readOnlineName, writeOnlineSession } from "../online-session";
import styles from "../online.module.css";

type Phase = "idle" | "waiting" | "cancelling" | "error";

export function QuickMatchEntry() {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);
  const clientRef = useRef<QuickMatchClient | null>(null);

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
    dispose();
    setError(null);
    setPhase("waiting");
    const name = readOnlineName();
    const joinMessage = {
      type: "queue" as const,
      v: PROTOCOL_VERSION,
      action: "join" as const,
      ...(name === undefined ? {} : { name }),
    };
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
    setPhase("cancelling");
    if (
      !client.send({
        type: "queue",
        v: PROTOCOL_VERSION,
        action: "cancel",
      })
    ) {
      dispose();
      setPhase("error");
      setError("Not connected to the game server.");
    }
  };

  const waiting = phase === "waiting" || phase === "cancelling";

  return (
    <>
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
          onClick={start}
        >
          Quick match
        </button>
      )}
      {phase === "error" && error !== null ? (
        <p className={styles.error} role="alert" data-testid="quick-match-error">
          {error}
        </p>
      ) : null}
    </>
  );
}
