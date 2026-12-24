"use client";

/**
 * Criar sala e entrar por código sem sair da mesa (#1303): o `hello` vai daqui,
 * e a tela só troca para `/online/room/<code>` com o assento já guardado. O
 * código errado e a sala cheia ficam no próprio campo.
 */

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  onlineSeatName,
  onlineWsUrl,
  readOnlineAuthToken,
  writeOnlineSession,
} from "@/app/online/online-session";
import { PROTOCOL_VERSION, type ClientMessage, type DeckChoice } from "@/lib/sim/online";
import { connectOnline, type OnlineConnection } from "@/lib/sim/online/connection";
import { failureNotice, type SearchNotice } from "./search-model";

/** Sem resposta depois disto, o servidor é dado como fora do ar. */
const CONNECT_LIMIT_MS = 15_000;
/** Depois de "Cancel", quanto esperar o servidor para devolver o assento. */
const CANCEL_LIMIT_MS = 3_000;
/** Depois do `welcome`, quanto a página da sala tem para retomar o assento. */
const HANDOFF_LIMIT_MS = 10_000;

export type EntryError = "nocode" | "full";

export const ENTRY_ERROR_TEXT: Readonly<Record<EntryError, string>> = {
  nocode: "No room with this code. Check it with your friend.",
  full: "This room is full. You can watch instead.",
};

type Hello = Extract<ClientMessage, { type: "hello" }>;

export function useRoomEntry({
  accountName,
  authToken,
  onNotice,
}: {
  readonly accountName: string;
  readonly authToken?: string;
  readonly onNotice: (notice: SearchNotice) => void;
}) {
  const router = useRouter();
  const [phase, setPhase] = useState<"idle" | "creating" | "joining">("idle");
  const [error, setError] = useState<EntryError | null>(null);
  /** O servidor já deu o assento; a página da sala está abrindo. */
  const [entered, setEntered] = useState(false);
  const attempt = useRef<(() => void) | null>(null);

  const cancel = useCallback(() => {
    attempt.current?.();
    attempt.current = null;
    setPhase("idle");
  }, []);

  useEffect(() => cancel, [cancel]);

  const run = useCallback(
    (next: "creating" | "joining", rest: Omit<Hello, "type" | "v" | "name" | "authToken">) => {
      attempt.current?.();
      setPhase(next);
      setError(null);
      setEntered(false);
      const token = readOnlineAuthToken(authToken);
      const name = onlineSeatName(accountName) ?? "Player";
      let done = false;
      let cancelled = false;
      let handedOff = false;
      let timer = 0;
      let connection: OnlineConnection | null = null;
      const finish = () => {
        done = true;
        window.clearTimeout(timer);
        connection?.dispose();
      };
      const fail = (code: string, message?: string) => {
        finish();
        if (cancelled) return;
        attempt.current = null;
        setPhase("idle");
        if (code === "room_not_found") setError("nocode");
        else if (code === "room_full") setError("full");
        else onNotice(failureNotice(code, message));
      };
      try {
        connection = connectOnline({
          url: onlineWsUrl(),
          hello: () => ({
            type: "hello",
            v: PROTOCOL_VERSION,
            name,
            ...rest,
            ...(token === undefined ? {} : { authToken: token }),
          }),
          handlers: {
            onStatus(status) {
              // Sem reconexão depois do assento: o `hello` criaria ou entraria de novo.
              if (handedOff && status === "reconnecting") connection?.dispose();
              if (!done && (status === "reconnecting" || status === "closed")) fail("network");
            },
            onMessage(message) {
              if (done) return;
              if (message.type === "error") fail(message.code, message.message);
              if (message.type !== "welcome") return;
              if (cancelled) {
                // A sala saiu depois do cancelamento: devolve o assento.
                connection?.send({ type: "leave", v: PROTOCOL_VERSION });
                finish();
                return;
              }
              if (message.token !== undefined && message.seat !== undefined) {
                writeOnlineSession(message.roomCode, message.token, message.seat);
              }
              // O socket fica aberto até o `resume` da sala fechá-lo (4001):
              // fechar agora faria o amigo ver "lost connection" (#1303).
              done = true;
              handedOff = true;
              window.clearTimeout(timer);
              window.setTimeout(() => connection?.dispose(), HANDOFF_LIMIT_MS);
              setEntered(true);
              router.push(`/online/room/${message.roomCode}`);
            },
          },
        });
      } catch {
        fail("network");
        return;
      }
      timer = window.setTimeout(() => fail("network"), CONNECT_LIMIT_MS);
      attempt.current = () => {
        if (done) return;
        cancelled = true;
        window.clearTimeout(timer);
        timer = window.setTimeout(finish, CANCEL_LIMIT_MS);
      };
    },
    [accountName, authToken, onNotice, router],
  );

  const create = useCallback(
    ({
      deck,
      undo,
      seed,
      bestOf,
    }: {
      readonly deck?: DeckChoice;
      readonly undo: boolean;
      readonly seed?: number;
      /** Melhor de 3 (#1488): o servidor não aceita junto com undo. */
      readonly bestOf?: 3;
    }) =>
      run("creating", {
        action: "create",
        ...(seed === undefined ? {} : { seed }),
        ...(undo && bestOf === undefined ? { practice: true } : {}),
        ...(bestOf === undefined ? {} : { bestOf }),
        ...(deck === undefined ? {} : { deck }),
      }),
    [run],
  );
  const join = useCallback(
    (code: string) => run("joining", { action: "join", roomCode: code }),
    [run],
  );
  const clearError = useCallback(() => setError(null), []);

  return { phase, entered, error, setError, clearError, create, join, cancel };
}
