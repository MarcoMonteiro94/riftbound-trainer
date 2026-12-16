"use client";

/**
 * The showdown prompt next to its battlefield (#474, spec §7 and rule 15).
 * While a Showdown is open and the seat holds Focus with nothing else to
 * decide, the legal action (pass Focus) sits beside the contested battlefield
 * instead of only in the dock: a popover of about 140x50 to the right of the
 * battlefield card on desktop, a 264x47 strip above the battlefield row on
 * phones. The button is green and names the action; ✕ hides it until the
 * Focus changes hands (the dock keeps the same action).
 */

import { useState } from "react";
import type { CardDefinitionMap, IntentInput, Seat } from "@/lib/sim/engine";
import { useDispatch, useLegalIntents, usePendingDecision, useView } from "@/lib/sim/client/react";
import { anchorVars, useAnchorRect } from "./use-anchor-rect";
import styles from "./battlefield-prompt.module.css";

export interface BattlefieldPromptProps {
  readonly seat: Seat;
  readonly defs: CardDefinitionMap;
}

type PassFocus = Extract<IntentInput, { type: "passFocus" }>;

export function BattlefieldPrompt({ seat, defs }: BattlefieldPromptProps) {
  const view = useView(seat);
  const intents = useLegalIntents(seat);
  const dispatch = useDispatch();
  const decision = usePendingDecision(seat);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const showdown = view.showdown;
  const intent = intents.find(
    (candidate): candidate is PassFocus => candidate.type === "passFocus",
  );
  const key =
    showdown === null ? null : `${showdown.battlefield}:${showdown.focusPasses.length}:${view.seq}`;
  const focusKey =
    showdown === null
      ? null
      : `${showdown.battlefield}:${showdown.focus}:${showdown.focusPasses.length}`;
  const active =
    showdown !== null &&
    intent !== undefined &&
    decision === null &&
    view.status.kind !== "finished" &&
    dismissed !== focusKey;
  const art = useAnchorRect(
    active ? `[data-battlefield-id="${showdown.battlefield}"] [data-bf-art]` : null,
    key,
  );
  const row = useAnchorRect(active ? '[data-area="battlefields"]' : null, key);
  if (!active) return null;

  const who = (player: Seat) => (player === seat ? "You" : "Opponent");
  const combat = showdown.combat;
  const title = combat !== null ? `${who(combat.attacker)} ⚔ ${who(combat.defender)}` : "Showdown";
  const place = defs[view.cards[showdown.battlefield]?.defId ?? ""]?.name ?? "the battlefield";
  return (
    <section
      className={styles.prompt}
      aria-label={`Showdown at ${place}`}
      data-testid="battlefield-prompt"
      data-anchored={art !== null ? "true" : undefined}
      style={{ ...anchorVars("bf-art", art), ...anchorVars("bf-row", row) }}
    >
      <span className={styles.flag} aria-hidden="true">
        <svg
          viewBox="0 0 24 24"
          width="14"
          height="14"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        >
          <path d="M5 21V4h11l-2 4 2 4H5" />
        </svg>
      </span>
      <p className={styles.title}>
        <span className={styles.titleText}>{title}</span>
        <span className={styles.place}>{place}</span>
      </p>
      <button
        type="button"
        className={styles.close}
        aria-label="Hide showdown prompt"
        onClick={() => setDismissed(focusKey)}
      >
        <svg
          viewBox="0 0 24 24"
          width="12"
          height="12"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
        >
          <path d="M6 6l12 12M18 6 6 18" />
        </svg>
      </button>
      <button
        type="button"
        className={styles.action}
        data-testid="battlefield-action"
        onClick={() => {
          const result = dispatch(intent);
          setError(result.ok ? null : result.error.message);
        }}
      >
        Pass Focus
      </button>
      {error ? (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      ) : null}
    </section>
  );
}
