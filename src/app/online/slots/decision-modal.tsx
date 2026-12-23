"use client";

/**
 * #1031: overlay de decisão do online. Qualquer decisão pendente do assento da
 * tela (todos os kinds do `DecisionHost`) abre num diálogo central com scrim e
 * o mesmo padrão visual do modal de resposta (#992). #1284: o painel lateral
 * (desktop) e o rail (celular) ficam vivos fora do scrim, sem `aria-modal`;
 * só o field fica inert, exceto `chooseObjects` no board, onde fica clicável
 * para os alvos na mesa responderem o pick. O oponente não recebe overlay:
 * continua vendo o estado de espera no PriorityNotice/placa.
 */

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Seat } from "@/lib/sim/engine";
import type { ConnectionStatus } from "@/lib/sim/online/connection";
import {
  useMatchClocks,
  useMatchController,
  usePendingDecision,
  useView,
} from "@/lib/sim/client/react";
import { askingChainItem, replacementOrderOptions } from "@/lib/sim/client";
import { DecisionHost } from "@/components/table/DecisionHost";
import {
  decisionCollapsedQuestion,
  decisionQuestion,
  decisionSourceName as collapsedSourceName,
  decisionTokenStep,
} from "@/components/table/MainActionBand";
import { useOpponentName } from "@/components/table/opponent-name";
import {
  isolateDecisionBackground,
  restoreDecisionBackground,
} from "@/components/table/decision-background";
import { useDesktopPanel } from "@/components/table/use-desktop-panel";
import { useDecisionOffset } from "@/components/table/use-decision-offset";
import {
  decisionBarForTargets,
  decisionLayout,
  decisionFromChain,
  offBoardOptions,
  pickFromHand,
  playLocationChoice,
  moveDestinationChoice,
} from "@/components/table/decision-layout";
import { formatClock } from "./online-plates";
import styles from "@/components/table/decision-dialog.module.css";

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export interface OnlineDecisionDialogProps {
  /** The seat this browser plays. Only it sees the modal. */
  readonly seat: Seat;
  readonly connection: ConnectionStatus;
}

interface DecisionClock {
  readonly label: string;
  readonly aria: string;
  readonly muted: boolean;
}

function useDecisionClock(seat: Seat, connection: ConnectionStatus): DecisionClock {
  const clocks = useMatchClocks();
  const deadline = clocks.actionDeadlineAt[seat];
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (deadline === undefined) return;
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, [deadline]);
  if (connection !== "connected") {
    return { label: "Paused", aria: "Timer paused", muted: true };
  }
  if (deadline === undefined) {
    return { label: "No timer", aria: "No timer", muted: true };
  }
  const label = formatClock(deadline, now) ?? "0:00";
  return { label, aria: `Time left ${label}`, muted: false };
}

/** The card asking a decision that has no DecisionSource of its own in the panel. */
function decisionSourceName(
  view: ReturnType<typeof useView>,
  defs: ReturnType<typeof useMatchController>["defs"],
  decision: NonNullable<ReturnType<typeof usePendingDecision>>,
): string | null {
  if (decision.kind === "chooseObjects") return null;
  if (decision.kind === "yesNo" && decisionFromChain(view, decision)) return null;
  if (
    decision.kind === "chooseTopOrBottom" ||
    decision.kind === "chooseOption" ||
    decision.kind === "choosePlayer"
  ) {
    return null;
  }
  if (decision.kind === "chooseMode" && replacementOrderOptions(decision) !== null) return null;
  if (typeof decision.params.source === "string") {
    const card = view.cards[decision.params.source as keyof typeof view.cards];
    return card === undefined ? null : (defs[card.defId]?.name ?? null);
  }
  const item = askingChainItem(view, decision);
  const sourceId = item?.sourceId ?? null;
  const card = sourceId === null ? undefined : view.cards[sourceId];
  return card === undefined ? null : (defs[card.defId]?.name ?? null);
}

/**
 * Online-only decision surface. Mounted inside the table's `PickProvider` so
 * `chooseObjects` shares the board selection, rendered through a portal over
 * the table so it never sits inside the side rail or gets clipped by it.
 */
export function OnlineDecisionDialog({ seat, connection }: OnlineDecisionDialogProps) {
  const controller = useMatchController();
  const opponentName = useOpponentName();
  const decision = usePendingDecision(seat);
  const view = useView(seat);
  const clock = useDecisionClock(seat, connection);
  const baseId = useId();
  const titleId = `${baseId}-title`;
  const dialogId = `${baseId}-dialog`;
  const dialogRef = useRef<HTMLElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const reopenRef = useRef<HTMLButtonElement>(null);
  const [minimizedId, setMinimizedId] = useState<string | null>(null);
  const desktop = useDesktopPanel();

  const mine = decision !== null && decision.seat === seat ? decision : null;
  const onTable = mine !== null && decisionLayout(view, mine) === "objects";
  const offBoard = mine !== null && mine.kind === "chooseObjects" && offBoardOptions(view, mine);
  const fromHand = mine !== null && onTable ? pickFromHand(view, mine, seat) : false;
  const targetBar =
    mine !== null && onTable && !fromHand ? decisionBarForTargets(view, mine, seat) : null;
  const sourceName = mine === null ? null : decisionSourceName(view, controller.defs, mine);
  const decisionId = mine?.id;
  // #1389: a Location to play to is picked on the table, so that dialog starts minimized and
  // `minimizedId` then holds the one the player opened; #1418: a Move destination too.
  const startsMinimized = playLocationChoice(mine) || moveDestinationChoice(mine);
  const minimized = decisionId !== undefined && (minimizedId === decisionId) !== startsMinimized;
  const openId = minimized ? undefined : decisionId;

  useDecisionOffset(dialogRef, openId !== undefined && onTable && desktop, decisionId);
  // #1284: the side panel (desktop) or board rail (phones) stays live while
  // the decision is open, only the board field is inert unless the choice is
  // made on it, and Tab reaches both dialog and panel.
  useEffect(() => {
    if (openId === undefined) return;
    const dialog = dialogRef.current;
    if (dialog === null) return;
    const main = document.querySelector<HTMLElement>('[data-testid="match-table"]');
    if (main === null) return;
    const changed = isolateDecisionBackground({ dialog, main, desktop, passthrough: onTable });
    return () => restoreDecisionBackground(changed);
  }, [openId, onTable, desktop]);

  // Focus starts on the heading and returns where it was when the decision
  // resolves or folds.
  useEffect(() => {
    if (openId === undefined) return;
    const dialog = dialogRef.current;
    if (dialog === null) return;
    const main = document.querySelector<HTMLElement>('[data-testid="match-table"]');
    const activeBefore =
      document.activeElement instanceof HTMLElement &&
      document.activeElement !== document.body &&
      document.activeElement !== document.documentElement
        ? document.activeElement
        : null;
    const heading =
      headingRef.current ?? dialog.querySelector<HTMLElement>("[data-decision-heading]");
    (heading ?? dialog.querySelector<HTMLElement>(FOCUSABLE))?.focus({ preventScroll: true });
    return () => {
      if (
        activeBefore !== null &&
        activeBefore.isConnected &&
        !activeBefore.hasAttribute("inert") &&
        !(activeBefore as HTMLButtonElement).disabled &&
        activeBefore.getAttribute("aria-disabled") !== "true"
      ) {
        activeBefore.focus({ preventScroll: true });
      } else {
        const primary = main?.querySelector<HTMLElement>(
          '[data-testid="chain-action"]:not([disabled])',
        );
        if (primary !== undefined && primary !== null) {
          primary.focus({ preventScroll: true });
        } else {
          main?.focus({ preventScroll: true });
        }
      }
    };
  }, [openId]);

  useEffect(() => {
    if (minimized) reopenRef.current?.focus({ preventScroll: true });
  }, [minimized]);

  if (mine === null) return null;
  if (minimized) {
    const title = collapsedSourceName(view, controller.defs, mine) ?? "Decision";
    const tokenStep = decisionTokenStep(controller.defs, mine);
    const question = decisionCollapsedQuestion(
      title,
      decisionQuestion(view, controller.defs, mine, seat, opponentName),
    );
    const summary = [title, tokenStep, question]
      .filter((part): part is string => part !== null && part !== "")
      .join(", ");
    return (
      <button
        ref={reopenRef}
        type="button"
        className={styles.reopen}
        data-testid="decision-reopen"
        data-shortcut-control="reopen"
        aria-label={`Show decision: ${summary}, ${clock.label}`}
        aria-expanded="false"
        aria-controls={dialogId}
        onClick={() => setMinimizedId(startsMinimized ? (decisionId ?? null) : null)}
      >
        <span className={styles.reopenCopy}>
          <span className={styles.reopenTitle} data-testid="decision-reopen-title">
            {title}
          </span>
          <span className={styles.reopenSource} data-testid="decision-reopen-source">
            {tokenStep === null ? null : <span className={styles.reopenStep}>{tokenStep} </span>}
            {question}
          </span>
        </span>
        <span className={styles.reopenMeta}>
          <span
            className={styles.reopenTimer}
            role="timer"
            aria-label={clock.aria}
            data-testid="decision-reopen-timer"
          >
            {clock.label}
          </span>
          <span className={styles.reopenAction} aria-hidden="true">
            Show
          </span>
        </span>
      </button>
    );
  }
  if (typeof document === "undefined") return null;
  const layer = (
    <div
      className={styles.layer}
      data-testid="decision-layer"
      data-online-decision="true"
      data-panel-live="true"
      data-passthrough={onTable ? "true" : undefined}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !onTable) event.preventDefault();
      }}
    >
      <section
        ref={dialogRef}
        id={dialogId}
        className={styles.dialog}
        role="dialog"
        aria-labelledby={titleId}
        data-testid="decision"
        data-modal="true"
        data-panel-live="true"
        data-online-decision="true"
        data-decision-kind={mine.kind}
        data-placement="center"
        data-passthrough={onTable ? "true" : undefined}
        data-off-board={offBoard ? "true" : undefined}
        data-from-hand={fromHand ? "true" : undefined}
        data-target-bar={targetBar ?? undefined}
      >
        <header className={styles.head}>
          <div className={styles.headCopy}>
            <p className={styles.kicker} data-decision-kicker="">
              Your Decision
            </p>
            <h2
              id={titleId}
              ref={headingRef}
              tabIndex={-1}
              className={styles.headTitle}
              data-decision-heading=""
            >
              Decision
            </h2>
            {sourceName === null ? null : (
              <p className={styles.sourceName} data-testid="decision-source-name">
                {sourceName}
              </p>
            )}
          </div>
          <div className={styles.headTools}>
            <span
              className={styles.timer}
              data-muted={clock.muted ? "true" : undefined}
              role="timer"
              aria-label={clock.aria}
              data-testid="decision-timer"
            >
              {clock.label}
            </span>
            <button
              type="button"
              className={styles.minimize}
              data-testid="decision-minimize"
              data-shortcut-control="minimize"
              aria-label="Minimize decision"
              aria-expanded="true"
              aria-controls={dialogId}
              onClick={() => setMinimizedId(startsMinimized ? null : (decisionId ?? null))}
            >
              Minimize
            </button>
          </div>
        </header>
        <div className={styles.body}>
          <DecisionHost seat={seat} defs={controller.defs} />
        </div>
      </section>
    </div>
  );
  return createPortal(
    layer,
    document.querySelector('[data-testid="match-table"]') ?? document.body,
  );
}
