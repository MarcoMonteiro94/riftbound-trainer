"use client";

/**
 * #1163: a decisão pendente da prática virou o mesmo diálogo central do online
 * (centro da área do board no desktop, Minimize no header, barra minimizada
 * compacta). #1284: o painel lateral (desktop) e o rail (celular) ficam vivos
 * fora do scrim; só o field fica inert, exceto chooseObjects no board.
 */

import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Seat } from "@/lib/sim/engine";
import { objectBounds, targetSides } from "@/lib/sim/client";
import { useMatchController, usePendingDecision, useView } from "@/lib/sim/client/react";
import { DecisionHost } from "@/components/table/DecisionHost";
import {
  decisionCollapsedQuestion,
  decisionQuestion,
  decisionSourceName,
  decisionTokenStep,
} from "@/components/table/MainActionBand";
import { useOpponentName } from "@/components/table/opponent-name";
import {
  isolateDecisionBackground,
  restoreDecisionBackground,
} from "@/components/table/decision-background";
import { useDesktopPanel } from "@/components/table/use-desktop-panel";
import {
  decisionBarForTargets,
  decisionLayout,
  pickFromHand,
  playLocationChoice,
  promptOnTable,
  targetPickSheet,
} from "@/components/table/decision-layout";
import { usePick } from "@/components/table/pick-interaction";
import modalStyles from "@/components/table/decision-dialog.module.css";
import styles from "./match-table.module.css";

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export interface PracticeDecisionSectionProps {
  readonly seat: Seat;
  readonly setupOpen: boolean;
  readonly setupButton?: ReactNode;
}

/**
 * The pending decision, answered through the shared `DecisionHost` (#118): a
 * centred modal on the table for every viewport (#1163), with a compact
 * minimized bar and the existing "No decision pending." placeholder in the rail.
 */
export function PracticeDecisionSection({
  seat,
  setupOpen,
  setupButton,
}: PracticeDecisionSectionProps) {
  const { defs } = useMatchController();
  const decision = usePendingDecision(seat);
  const view = useView(seat);
  const pick = usePick();
  const opponentName = useOpponentName();
  const mine = decision !== null && decision.seat === seat ? decision : null;
  const pending = decision !== null;
  const layout = mine === null ? null : decisionLayout(view, mine);
  const targetSheet =
    mine !== null && pick !== null && pick.decisionId === mine.id
      ? targetPickSheet({
          targeting: pick.targeting,
          onTable: pick.onTable,
          bounds: objectBounds(mine),
          selected: pick.selected.length,
          onlyFriendly: targetSides(view, defs, mine)?.onlyFriendly === true,
        })
      : "open";
  const visibleSheet = mine !== null && targetSheet !== "hidden";
  const [toggledId, setToggledId] = useState<string | null>(null);
  const [mobile, setMobile] = useState(false);
  const desktop = useDesktopPanel();
  const decisionId = decision?.id;
  const toggled = decisionId !== undefined && toggledId === decisionId;
  // #1389: a Location to play to is picked on the table, as for a unit: the dialog starts folded.
  const defaultCollapsed = playLocationChoice(mine) || (mobile && targetSheet === "collapsed");
  const collapsed = visibleSheet && defaultCollapsed !== toggled;
  const modal = visibleSheet && !collapsed;
  const passthrough = layout === "objects";
  const fromHand = mine !== null && layout === "objects" && pickFromHand(view, mine, seat);
  const targetBar =
    mine !== null && layout === "objects" && !fromHand
      ? decisionBarForTargets(view, mine, seat)
      : null;
  const tablePrompt = mine !== null && layout === "prompt" && promptOnTable(mine);
  const hiddenForTarget = mine !== null && targetSheet === "hidden";
  const baseId = useId();
  const headingId = `${baseId}-title`;
  const dialogId = `${baseId}-dialog`;
  const sectionRef = useRef<HTMLElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const reopenRef = useRef<HTMLButtonElement>(null);
  const setupOpenRef = useRef(setupOpen);
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  useEffect(() => {
    setupOpenRef.current = setupOpen;
  }, [setupOpen]);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const query = window.matchMedia("(max-width: 899.98px)");
    const update = () => setMobile(query.matches);
    update();
    if (typeof query.addEventListener === "function") {
      query.addEventListener("change", update);
      return () => query.removeEventListener("change", update);
    }
    query.addListener(update);
    return () => query.removeListener(update);
  }, []);

  // #1284: while the decision is open the side panel (desktop) or board rail
  // (phones) stays live, only the board field is inert unless the choice is
  // made on it, and Tab reaches both the dialog and the panel (no aria-modal
  // or focus trap while the panel is alive).
  useEffect(() => {
    if (!modal || setupOpen) return;
    const dialog = sectionRef.current;
    if (dialog === null) return;
    const main = document.querySelector<HTMLElement>('[data-testid="match-table"]');
    if (main === null) return;
    const changed = isolateDecisionBackground({ dialog, main, desktop, passthrough });
    return () => restoreDecisionBackground(changed);
  }, [modal, passthrough, setupOpen, mounted, desktop]);

  // Focus starts on the heading and returns where it was when the decision
  // resolves or folds.
  useEffect(() => {
    if (!modal || setupOpen) return;
    const dialog = sectionRef.current;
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
      if (setupOpenRef.current) return;
      if (
        activeBefore !== null &&
        activeBefore.isConnected &&
        !activeBefore.hasAttribute("inert") &&
        !(activeBefore as HTMLButtonElement).disabled &&
        activeBefore.getAttribute("aria-disabled") !== "true"
      ) {
        activeBefore.focus({ preventScroll: true });
      } else {
        main?.focus({ preventScroll: true });
      }
    };
  }, [modal, setupOpen, mounted]);

  useEffect(() => {
    if (!modal) return;
    headingRef.current?.focus({ preventScroll: true });
  }, [modal, decisionId, mounted]);

  useEffect(() => {
    if (collapsed) reopenRef.current?.focus({ preventScroll: true });
  }, [collapsed]);

  const placeholder = (
    <section
      className={`${styles.panelSection}${
        hiddenForTarget || (mine !== null && !mounted) ? ` ${styles.decisionHidden}` : ""
      }`}
      aria-label="Decision"
      data-testid="decision"
      data-preview-avoid={pending ? true : undefined}
      data-layout={layout ?? undefined}
      data-target-bar={targetBar ?? undefined}
      data-target-sheet={mine !== null && targetSheet !== "open" ? targetSheet : undefined}
      data-from-hand={fromHand ? "true" : undefined}
      data-table-prompt={tablePrompt ? "true" : undefined}
    >
      <div className={styles.sheetHead}>
        <h2 className={styles.panelTitle}>Decision</h2>
      </div>
      {mine !== null && !mounted ? null : <DecisionHost seat={seat} defs={defs} />}
    </section>
  );

  if (mine === null) return placeholder;
  if (!mounted || !visibleSheet) return placeholder;

  if (collapsed) {
    const title = decisionSourceName(view, defs, mine) ?? "Decision";
    const tokenStep = decisionTokenStep(defs, mine);
    const question = decisionCollapsedQuestion(
      title,
      decisionQuestion(view, defs, mine, seat, opponentName),
    );
    const summary = [title, tokenStep, question]
      .filter((part): part is string => part !== null && part !== "")
      .join(", ");
    return (
      <section
        className={styles.sheetCollapsed}
        aria-label="Decision"
        data-testid="decision"
        data-collapsed="true"
        data-preview-avoid={pending ? true : undefined}
        data-layout={layout ?? undefined}
        data-target-bar={targetBar ?? undefined}
        data-target-sheet={targetSheet !== "open" ? targetSheet : undefined}
        data-from-hand={fromHand ? "true" : undefined}
        data-table-prompt={tablePrompt ? "true" : undefined}
      >
        <div className={styles.collapsedHead}>
          <div className={styles.collapsedCopy}>
            <span className={styles.collapsedTitle} data-testid="decision-collapsed-title">
              {title}
            </span>
            <span className={styles.collapsedQuestion} data-testid="decision-collapsed-question">
              {tokenStep === null ? null : (
                <span className={styles.collapsedStep}>{tokenStep} </span>
              )}
              {question}
            </span>
          </div>
          <div className={styles.sheetControls}>
            {setupButton}
            <button
              ref={reopenRef}
              type="button"
              className={styles.sheetToggle}
              data-shortcut-control="reopen"
              aria-label={`Show decision: ${summary}`}
              aria-expanded="false"
              aria-controls={dialogId}
              onClick={() => setToggledId(toggled ? null : (decisionId ?? null))}
            >
              Show decision
            </button>
          </div>
        </div>
      </section>
    );
  }

  if (typeof document === "undefined") return placeholder;

  const layer = (
    <div
      className={modalStyles.layer}
      data-testid="decision-layer"
      data-surface="practice"
      data-panel-live="true"
      data-passthrough={passthrough ? "true" : undefined}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !passthrough) event.preventDefault();
      }}
    >
      <section
        ref={sectionRef}
        id={dialogId}
        className={modalStyles.dialog}
        data-surface="practice"
        role="dialog"
        aria-labelledby={headingId}
        data-testid="decision"
        data-modal="true"
        data-panel-live="true"
        data-preview-avoid={pending ? true : undefined}
        data-decision-kind={mine.kind}
        data-layout={layout ?? undefined}
        data-target-bar={targetBar ?? undefined}
        data-passthrough={passthrough ? "true" : undefined}
        data-off-board={layout === "top" ? "true" : undefined}
        data-target-sheet={targetSheet !== "open" ? targetSheet : undefined}
        data-from-hand={fromHand ? "true" : undefined}
        data-table-prompt={tablePrompt ? "true" : undefined}
      >
        <div className={modalStyles.head}>
          <div className={modalStyles.headCopy}>
            <p className={modalStyles.kicker} data-decision-kicker="">
              Your Decision
            </p>
            <h2
              id={headingId}
              ref={headingRef}
              tabIndex={-1}
              className={modalStyles.headTitle}
              data-decision-heading=""
            >
              Decision
            </h2>
          </div>
          <div className={modalStyles.headTools}>
            {setupButton}
            <button
              type="button"
              className={modalStyles.minimize}
              data-testid="decision-minimize"
              data-shortcut-control="minimize"
              aria-label="Minimize"
              aria-expanded="true"
              aria-controls={dialogId}
              onClick={() => setToggledId(toggled ? null : (decisionId ?? null))}
            >
              Minimize
            </button>
          </div>
        </div>
        <div className={modalStyles.body}>
          <DecisionHost seat={seat} defs={defs} />
        </div>
      </section>
    </div>
  );
  return createPortal(
    layer,
    document.querySelector('[data-testid="match-table"]') ?? document.body,
  );
}
