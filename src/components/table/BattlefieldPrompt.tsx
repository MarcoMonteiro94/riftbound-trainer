"use client";

/**
 * The showdown label next to its battlefield (#474, spec §7 and rule 15).
 * While a Showdown is open and the seat holds Focus with nothing else to
 * decide, a small label beside the contested battlefield card says what is
 * open and who holds Focus. It carries no button: the one action, Pass Focus,
 * stays in the action column, so the screen never offers it twice. Desktop
 * only; on phones the battlefield's own Showdown and Focus tags say the same.
 */

import type { CardDefinitionMap, Seat } from "@/lib/sim/engine";
import { useLegalIntents, usePendingDecision, useView } from "@/lib/sim/client/react";
import { anchorVars, useAnchorRect } from "./use-anchor-rect";
import styles from "./battlefield-prompt.module.css";

export interface BattlefieldPromptProps {
  readonly seat: Seat;
  readonly defs: CardDefinitionMap;
}

export function BattlefieldPrompt({ seat, defs }: BattlefieldPromptProps) {
  const view = useView(seat);
  const intents = useLegalIntents(seat);
  const decision = usePendingDecision(seat);
  const showdown = view.showdown;
  const canPass = intents.some((candidate) => candidate.type === "passFocus");
  const key =
    showdown === null ? null : `${showdown.battlefield}:${showdown.focusPasses.length}:${view.seq}`;
  const active =
    showdown !== null && canPass && decision === null && view.status.kind !== "finished";
  const art = useAnchorRect(
    active ? `[data-battlefield-id="${showdown.battlefield}"] [data-bf-art]` : null,
    key,
  );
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
      style={anchorVars("bf-art", art)}
    >
      <p className={styles.title}>
        <span className={styles.titleText}>{title}</span>
        <span className={styles.place}>{place}</span>
      </p>
      <p className={styles.focus}>
        Focus: <strong>You</strong>
      </p>
    </section>
  );
}
