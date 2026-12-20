"use client";

/**
 * Slot I6c: status de prioridade/foco/decisão para dois humanos no painel da
 * mesa. Tudo vem da view projetada e dos intents legais do próprio assento
 * (`useView(seat)` / `useLegalIntents(seat)`): nunca lê a view do oponente.
 */

import type { Seat } from "@/lib/sim/engine";
import { useLegalIntents, useView } from "@/lib/sim/client/react";
import { derivePriorityState } from "@/lib/sim/client/online/priority-state";
import { responseSubject } from "@/lib/sim/client/online/response-window";
import type { RoomView } from "@/lib/sim/online";
import { useOpponentName } from "@/components/table/opponent-name";
import { useResponseWindow } from "@/components/table/response-window-context";
import panelStyles from "../../practice/match-table.module.css";
import textStyles from "../../practice/match-lifecycle.module.css";

export interface PriorityNoticeProps {
  readonly room: RoomView;
  readonly seat: Seat;
}

export function PriorityNotice({ room, seat }: PriorityNoticeProps) {
  const view = useView(seat);
  const legalIntents = useLegalIntents(seat);
  const opponentName = useOpponentName();
  const response = useResponseWindow();
  const state = derivePriorityState({ seat, view, legalIntents, opponentName });
  if (state === null) return null;
  const responseWindow = response?.window ?? null;
  const hint =
    responseWindow === null
      ? state.hint
      : `Respond to ${responseSubject(responseWindow.top)} or Pass.`;
  return (
    <section
      className={panelStyles.panelSection}
      aria-label="Priority"
      aria-live={response?.open === true ? "off" : "polite"}
      data-testid="online-priority-notice"
      data-response={responseWindow !== null ? "true" : undefined}
      data-room={room.code}
      data-status={state.status}
      data-holder={state.holder === null ? "none" : state.yours ? "you" : "opponent"}
      data-waiting={state.waiting ? "true" : undefined}
      data-chain={state.chainSize > 0 ? "true" : undefined}
      data-showdown={state.showdown ? "true" : undefined}
    >
      <h2 className={panelStyles.panelTitle}>Priority</h2>
      <p
        className={textStyles.title}
        data-testid="online-priority-title"
        style={{
          margin: 0,
          fontFamily: "var(--font-display)",
          fontSize: "var(--text-heading)",
          lineHeight: "var(--leading-heading)",
          color: state.yours ? "var(--color-primary)" : "var(--color-text)",
        }}
      >
        {state.title}
      </p>
      <p className={textStyles.muted} data-testid="online-priority-detail">
        {state.detail}
      </p>
      {hint !== null ? (
        <p
          className={textStyles.muted}
          data-testid="online-priority-hint"
          style={{ color: "var(--color-text)" }}
        >
          {hint}
        </p>
      ) : null}
    </section>
  );
}
