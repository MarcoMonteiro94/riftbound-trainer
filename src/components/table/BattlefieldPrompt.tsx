"use client";

/**
 * The showdown prompt beside its battlefield (#474, #537; spec §7 and rule 15).
 *
 * While a Showdown is open with nothing else to decide, a prompt next to the
 * contested battlefield says who fights ("You ⚔ Opponent"), who holds Focus
 * and carries the one action, Pass Focus. The action column keeps only its
 * empty dock meanwhile, so the screen never offers it twice. When the chain
 * holds something, Pass/Resolve sits on the chain panel instead and the
 * prompt only names the fight.
 *
 * Right after a battlefield is conquered or held, the same place shows the
 * point ("You conquered Zaun Warrens · +1") for a moment.
 *
 * Desktop: a small popover to the right of the battlefield card. Phones: a
 * strip in the board's chain slot (the --chain-slot-* box), which the chain
 * card uses instead while the chain holds something.
 */

import { useEffect, useState } from "react";
import type { CardDefinitionMap, Seat } from "@/lib/sim/engine";
import type { ConquestFeedback } from "@/lib/sim/client/feedback";
import { usePendingDecision, useView } from "@/lib/sim/client/react";
import { ChainAction } from "./ChainPanel";
import { anchorVars, useAnchorRect } from "./use-anchor-rect";
import styles from "./battlefield-prompt.module.css";
import { useOpponentName } from "./opponent-name";
import { useMainButtonPosition } from "./use-main-button-position";

/** How long the conquest note stays, as the toasts do. */
export const CONQUEST_NOTE_MS = 2600;

export interface BattlefieldPromptProps {
  readonly seat: Seat;
  readonly defs: CardDefinitionMap;
  /** The point just scored at a battlefield, from the match feedback. */
  readonly conquest?: ConquestFeedback | null;
}

function SwordsIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      width="14"
      height="14"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={styles.icon}
    >
      <path d="M14.5 17.5 3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M19 21l2-2" />
      <path d="M9.5 6.5 13 3h3v3l-3.5 3.5M5 14l4 4M7 17l-3 3M3 19l2 2" />
    </svg>
  );
}

function FlagIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      width="14"
      height="14"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={styles.icon}
    >
      <path d="M5 21V4M5 4h11l-2 4 2 4H5" />
    </svg>
  );
}

export function BattlefieldPrompt({ seat, defs, conquest = null }: BattlefieldPromptProps) {
  const position = useMainButtonPosition();
  const view = useView(seat);
  const opponentName = useOpponentName();
  const decision = usePendingDecision(seat);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const showdown = view.showdown;
  const over = view.status.kind === "finished";
  const fighting = showdown !== null && decision === null && !over;
  const note =
    !fighting && !over && conquest !== null && conquest.nonce !== dismissed ? conquest : null;
  // Keyed by the nonce: a re-render that rebuilds the same note keeps its timer.
  const noteNonce = note?.nonce ?? null;
  useEffect(() => {
    if (noteNonce === null) return;
    const timer = setTimeout(() => setDismissed(noteNonce), CONQUEST_NOTE_MS);
    return () => clearTimeout(timer);
  }, [noteNonce]);

  const battlefield = fighting ? showdown.battlefield : (note?.battlefield ?? null);
  const art = useAnchorRect(
    battlefield === null ? null : `[data-battlefield-id="${battlefield}"] [data-bf-art]`,
    `${battlefield}:${view.seq}`,
  );
  if (battlefield === null) return null;

  const who = (player: Seat) => (player === seat ? "You" : opponentName);
  const place = defs[view.cards[battlefield]?.defId ?? ""]?.name ?? "the battlefield";
  const shared = {
    "data-testid": "battlefield-prompt",
    "data-main-button": position,
    "data-preview-avoid": "",
    "data-anchored": art !== null ? "true" : undefined,
    "data-battlefield": battlefield,
    style: anchorVars("bf-art", art),
  } as const;

  if (note !== null) {
    const verb = note.method === "conquer" ? "conquered" : "held";
    return (
      <section
        {...shared}
        className={styles.prompt}
        role="status"
        aria-label={`${who(note.seat)} ${verb} ${note.name}`}
        data-mode="conquest"
        data-you={note.seat === seat ? "true" : undefined}
      >
        <p className={styles.title}>
          <FlagIcon />
          <span className={styles.titleText}>
            {note.seat === seat ? "You score" : `${opponentName} scores`}
          </span>
        </p>
        <p className={styles.line} data-testid="conquest-note">
          <span className={styles.lineText}>
            {who(note.seat)} {verb} <strong>{note.name}</strong>
          </span>
          <span className={styles.points}>+{note.amount}</span>
        </p>
      </section>
    );
  }

  if (!fighting) return null;
  const combat = showdown.combat;
  const title = combat !== null ? `${who(combat.attacker)} ⚔ ${who(combat.defender)}` : "Showdown";
  return (
    <section
      {...shared}
      className={styles.prompt}
      aria-label={`Showdown at ${place}`}
      data-mode="showdown"
      data-chain={view.chain.items.length > 0 ? "true" : undefined}
    >
      <div className={styles.text}>
        <p className={styles.title}>
          <SwordsIcon />
          <span className={styles.titleText}>{title}</span>
          <span className={styles.place}>{place}</span>
        </p>
        <p className={styles.line} data-testid="battlefield-prompt-focus">
          <span className={styles.lineText}>
            Focus: <strong>{showdown.focus === null ? "—" : who(showdown.focus)}</strong>
          </span>
        </p>
      </div>
      <div className={styles.act}>
        <ChainAction seat={seat} place="showdown" />
      </div>
    </section>
  );
}
