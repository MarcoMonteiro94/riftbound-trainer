"use client";

/**
 * Feedback da mesa (#269): o hook lê o último intent aplicado e devolve o que
 * animar em cartas/battlefields, o pulso da pontuação e os avisos transitórios;
 * `MatchNotice` mostra o aviso ativo numa região viva (`aria-live="polite"`)
 * que permanece no DOM para o leitor de tela anunciar cada troca — sem
 * `role="status"`, para não competir com os prompts `role="status"` da mesa.
 */

import { useEffect, useMemo, useState } from "react";
import type { GameEvent, Seat } from "@/lib/sim/engine";
import type { LogEntry } from "@/lib/sim/client";
import {
  buildMatchFeedback,
  EMPTY_FEEDBACK,
  type MatchFeedback,
  type MatchNotice as Notice,
} from "@/lib/sim/client/feedback";
import { useLog, useMatchController, useView } from "@/lib/sim/client/react";
import styles from "./match-feedback.module.css";

/** How long each transient notice stays on screen (ms). */
export const NOTICE_MS = 2600;

interface FeedbackBatch {
  readonly events: readonly GameEvent[];
  readonly nonce: number;
}

const EMPTY_BATCH: FeedbackBatch = { events: [], nonce: -1 };

/**
 * O feedback do último intent aplicado. A história que já estava no log ao
 * montar não conta como novidade; desfazer/refazer também não anima. O lote
 * fica guardado para o texto relativo ao assento ("Your turn") acompanhar a
 * troca automática de assento do hot-seat no mesmo commit da jogada.
 */
export function useMatchFeedback(
  seat: Seat,
  opponentName: "Opponent" | "Bot" = "Opponent",
): MatchFeedback {
  const log = useLog();
  const view = useView(seat);
  const { defs } = useMatchController();
  const [seenLog, setSeenLog] = useState<readonly LogEntry[]>(log);
  const [batch, setBatch] = useState<FeedbackBatch>(EMPTY_BATCH);
  let current = batch;
  if (log !== seenLog) {
    const fresh = log.length > seenLog.length ? log.slice(seenLog.length) : [];
    const next: FeedbackBatch =
      fresh.length === 0
        ? EMPTY_BATCH
        : { events: fresh.flatMap((entry) => entry.events), nonce: view.seq };
    setSeenLog(log);
    setBatch(next);
    current = next;
  }
  return useMemo(
    () =>
      current.events.length === 0
        ? EMPTY_FEEDBACK
        : buildMatchFeedback(current.events, view, defs, seat, current.nonce, opponentName),
    [current, view, defs, seat, opponentName],
  );
}

/**
 * Avisos transitórios não-modais ("Your turn", "Showdown at …", "You scored").
 * Um lote de eventos pode gerar mais de um aviso: eles aparecem em sequência.
 */
export function MatchNotice({ notices }: { readonly notices: readonly Notice[] }) {
  const [state, setState] = useState<{
    readonly batch: readonly Notice[];
    readonly index: number;
    readonly active: Notice | null;
  }>({ batch: notices, index: 0, active: notices[0] ?? null });
  const active = notices !== state.batch ? (notices[0] ?? null) : state.active;
  if (notices !== state.batch) {
    setState({ batch: notices, index: 0, active: notices[0] ?? null });
  }
  useEffect(() => {
    if (!active) return;
    const timer = setTimeout(() => {
      setState((prev) => {
        if (prev.active !== active) return prev;
        const next = prev.index + 1;
        return { ...prev, index: next, active: prev.batch[next] ?? null };
      });
    }, NOTICE_MS);
    return () => clearTimeout(timer);
  }, [active]);
  return (
    <div
      className={styles.live}
      aria-live="polite"
      aria-atomic="true"
      data-testid="match-notice-region"
    >
      {active ? (
        <span
          key={active.key}
          className={`${styles.notice} ${styles[active.kind]}`}
          data-testid="match-notice"
          data-kind={active.kind}
        >
          {active.text}
        </span>
      ) : null}
    </div>
  );
}
