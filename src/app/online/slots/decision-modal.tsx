"use client";

/**
 * #1031: modal/overlay de decisão do online. Qualquer decisão pendente do
 * assento da tela (todos os kinds do `DecisionHost`) abre num diálogo central
 * com scrim, foco preso/inert e o mesmo padrão visual do modal de resposta
 * (#992). O oponente não recebe overlay: continua vendo o estado de espera no
 * PriorityNotice/placa. Em `chooseObjects` no board o fundo fica translúcido
 * e o campo continua clicável, para os alvos na mesa responderem o pick.
 */

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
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
  decisionFromChain,
  offBoardOptions,
  pickFromHand,
} from "@/components/table/decision-layout";
import { formatClock } from "./online-plates";
import styles from "./decision-modal.module.css";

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

type Placement = "center" | "top" | "bottom";

interface InertChange {
  readonly element: HTMLElement;
  readonly hadInert: boolean;
  readonly previousAriaHidden: string | null;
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
  const decision = usePendingDecision(seat);
  const view = useView(seat);
  const clock = useDecisionClock(seat, connection);
  const baseId = useId();
  const titleId = `${baseId}-title`;
  const dialogRef = useRef<HTMLElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [placement, setPlacement] = useState<Placement>("center");

  const mine = decision !== null && decision.seat === seat ? decision : null;
  const onTable = mine !== null && mine.kind === "chooseObjects" && !offBoardOptions(view, mine);
  const offBoard = mine !== null && mine.kind === "chooseObjects" && offBoardOptions(view, mine);
  const fromHand = mine !== null && onTable ? pickFromHand(view, mine, seat) : false;
  const sourceName = mine === null ? null : decisionSourceName(view, controller.defs, mine);
  const decisionId = mine?.id;

  useLayoutEffect(() => {
    if (decisionId === undefined || !onTable) return;
    const choose = () => {
      const dialog = dialogRef.current;
      if (dialog === null) return;
      const rect = dialog.getBoundingClientRect();
      const width = Math.min(560, Math.max(0, window.innerWidth - 16));
      const height = rect.height > 0 ? rect.height : 220;
      const margin = 8;
      const left = Math.max(margin, (window.innerWidth - width) / 2);
      const topBox = {
        left,
        top: margin,
        right: left + width,
        bottom: margin + height,
      };
      const bottomBox = {
        left,
        top: window.innerHeight - margin - height,
        right: left + width,
        bottom: window.innerHeight - margin,
      };
      const targets = [
        ...document.querySelectorAll<HTMLElement>('[data-testid="match-table"] [data-pick-id]'),
      ].map((element) => element.getBoundingClientRect());
      const overlap = (
        a: { left: number; top: number; right: number; bottom: number },
        b: DOMRect,
      ) =>
        Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
        Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
      const topOverlap = targets.reduce((sum, target) => sum + overlap(topBox, target), 0);
      const bottomOverlap = targets.reduce((sum, target) => sum + overlap(bottomBox, target), 0);
      const next: Placement =
        topOverlap < bottomOverlap
          ? "top"
          : bottomOverlap < topOverlap
            ? "bottom"
            : fromHand
              ? "top"
              : "bottom";
      setPlacement((previous) => (previous === next ? previous : next));
    };
    choose();
    window.addEventListener("resize", choose);
    const frame = window.requestAnimationFrame(choose);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", choose);
    };
  }, [decisionId, onTable, fromHand]);

  // Focus starts on the heading, Tab stays inside the dialog, the rest of the
  // table is inert/aria-hidden (except the field for board targets) and focus
  // returns where it was when the decision resolves.
  useEffect(() => {
    if (decisionId === undefined) return;
    const dialog = dialogRef.current;
    if (dialog === null) return;
    const main = document.querySelector<HTMLElement>('[data-testid="match-table"]');
    const activeBefore =
      document.activeElement instanceof HTMLElement &&
      document.activeElement !== document.body &&
      document.activeElement !== document.documentElement
        ? document.activeElement
        : null;
    const changed: InertChange[] = [];
    const hide = (element: HTMLElement) => {
      changed.push({
        element,
        hadInert: element.hasAttribute("inert"),
        previousAriaHidden: element.getAttribute("aria-hidden"),
      });
      element.setAttribute("inert", "");
      element.setAttribute("aria-hidden", "true");
    };
    if (main !== null) {
      if (!onTable) {
        hide(main);
      } else {
        const field = main.querySelector<HTMLElement>('[data-area="field"]');
        if (field === null) {
          hide(main);
        } else {
          // Keep the field and its ancestors live; hide every sibling on the path.
          let node: HTMLElement | null = field;
          while (node !== null && node !== main) {
            const parent: HTMLElement | null = node.parentElement;
            if (parent === null) break;
            for (const child of Array.from(parent.children)) {
              if (child === node || !(child instanceof HTMLElement)) continue;
              hide(child);
            }
            node = parent;
          }
        }
      }
    }
    let lastFocused: HTMLElement | null = null;
    const remember = (event: FocusEvent) => {
      if (event.target instanceof HTMLElement) lastFocused = event.target;
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return;
      if (document.querySelector('[data-testid="card-preview-backdrop"]') !== null) return;
      const items = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (element) =>
          !element.hasAttribute("disabled") &&
          element.tabIndex !== -1 &&
          element.getClientRects().length > 0,
      );
      if (items.length === 0) {
        event.preventDefault();
        return;
      }
      const first = items[0]!;
      const last = items[items.length - 1]!;
      const active = document.activeElement;
      const activeInItems = active instanceof HTMLElement && items.includes(active);
      if (!activeInItems) {
        // A focused control can become disabled/unmounted when its selection
        // changes (e.g. a rune stepper). Continue from the last focused control
        // inside the dialog instead of jumping back to its first control.
        const anchor =
          active instanceof HTMLElement && dialog.contains(active) ? active : lastFocused;
        const next =
          anchor !== null && dialog.contains(anchor)
            ? event.shiftKey
              ? [...items]
                  .reverse()
                  .find(
                    (item) =>
                      (item.compareDocumentPosition(anchor) & Node.DOCUMENT_POSITION_FOLLOWING) !==
                      0,
                  )
              : items.find(
                  (item) =>
                    (anchor.compareDocumentPosition(item) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
                )
            : null;
        if (next !== null && next !== undefined) {
          event.preventDefault();
          next.focus({ preventScroll: true });
          return;
        }
        event.preventDefault();
        (event.shiftKey ? last : first).focus({ preventScroll: true });
        return;
      }
      if (event.shiftKey) {
        if (active === first) {
          event.preventDefault();
          last.focus({ preventScroll: true });
        }
      } else if (active === last) {
        event.preventDefault();
        first.focus({ preventScroll: true });
      }
    };
    dialog.addEventListener("focusin", remember);
    document.addEventListener("keydown", onKeyDown);
    const heading =
      headingRef.current ?? dialog.querySelector<HTMLElement>("[data-decision-heading]");
    (heading ?? dialog.querySelector<HTMLElement>(FOCUSABLE))?.focus({ preventScroll: true });
    return () => {
      dialog.removeEventListener("focusin", remember);
      document.removeEventListener("keydown", onKeyDown);
      for (const change of changed) {
        if (!change.hadInert) change.element.removeAttribute("inert");
        if (change.previousAriaHidden === null) change.element.removeAttribute("aria-hidden");
        else change.element.setAttribute("aria-hidden", change.previousAriaHidden);
      }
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
  }, [decisionId, onTable]);

  if (mine === null || typeof document === "undefined") return null;
  const layer = (
    <div
      className={styles.layer}
      data-testid="decision-layer"
      data-online-decision="true"
      data-passthrough={onTable ? "true" : undefined}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !onTable) event.preventDefault();
      }}
    >
      <section
        ref={dialogRef}
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid="decision"
        data-modal="true"
        data-online-decision="true"
        data-decision-kind={mine.kind}
        data-placement={onTable ? placement : "center"}
        data-passthrough={onTable ? "true" : undefined}
        data-off-board={offBoard ? "true" : undefined}
        data-from-hand={fromHand ? "true" : undefined}
      >
        <header className={styles.head}>
          <div className={styles.headCopy}>
            <p className={styles.kicker}>Your Decision</p>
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
          </div>
        </header>
        <div className={styles.body}>
          <DecisionHost seat={seat} defs={controller.defs} />
        </div>
      </section>
    </div>
  );
  return createPortal(layer, document.body);
}
