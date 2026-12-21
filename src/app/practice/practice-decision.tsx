"use client";

/**
 * #1163: a decisão pendente da prática virou o mesmo diálogo central do online
 * (centro do viewport, Minimize no header, barra minimizada compacta). Kinds
 * que escolhem alvos no board mantêm o campo clicável; os demais prendem
 * foco/inert na mesa e Minimize é o caminho para ver o board.
 */

import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Seat } from "@/lib/sim/engine";
import { objectBounds, targetSides } from "@/lib/sim/client";
import { useMatchController, usePendingDecision, useView } from "@/lib/sim/client/react";
import { DecisionHost } from "@/components/table/DecisionHost";
import {
  decisionLayout,
  pickFromHand,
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

interface InertChange {
  readonly element: HTMLElement;
  readonly hadInert: boolean;
  readonly previousAriaHidden: string | null;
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
  const decisionId = decision?.id;
  const toggled = decisionId !== undefined && toggledId === decisionId;
  const defaultCollapsed = mobile && targetSheet === "collapsed";
  const collapsed = visibleSheet && defaultCollapsed !== toggled;
  const modal = visibleSheet && !collapsed;
  const passthrough = layout === "objects";
  const fromHand = mine !== null && layout === "objects" && pickFromHand(view, mine, seat);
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

  // Focus starts on the heading, Tab stays inside the dialog, the rest of the
  // table is inert/aria-hidden (except the field for board targets) and focus
  // returns where it was when the decision resolves or folds.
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
      const field = main.querySelector<HTMLElement>('[data-area="field"]');
      const panel = main.querySelector<HTMLElement>('[data-area="panel"]');
      const body = field?.parentElement ?? null;
      // Practice keeps its region-level inert markers: header, rail, icons and
      // toasts inert directly, the panel children inert (Chain, prompts, log)
      // and the field live only for choices made on the board.
      for (const child of Array.from(main.children)) {
        if (!(child instanceof HTMLElement)) continue;
        if (child === dialog || child.contains(dialog)) continue;
        if (child === body || (field !== null && child.contains(field))) continue;
        if (panel !== null && child.contains(panel)) continue;
        hide(child);
      }
      for (const child of Array.from(panel?.children ?? [])) {
        if (child instanceof HTMLElement) hide(child);
      }
      for (const child of Array.from(body?.children ?? [])) {
        if (!(child instanceof HTMLElement)) continue;
        if (child === field) continue;
        if (child === panel || (panel !== null && child.contains(panel))) continue;
        hide(child);
      }
      if (field !== null && !passthrough) hide(field);
      if (field === null && body !== null) hide(body);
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
  }, [modal, passthrough, setupOpen, mounted]);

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
    return (
      <section
        className={styles.sheetCollapsed}
        aria-label="Decision"
        data-testid="decision"
        data-collapsed="true"
        data-preview-avoid={pending ? true : undefined}
        data-layout={layout ?? undefined}
        data-target-sheet={targetSheet !== "open" ? targetSheet : undefined}
        data-from-hand={fromHand ? "true" : undefined}
        data-table-prompt={tablePrompt ? "true" : undefined}
      >
        <div className={styles.collapsedHead}>
          <span className={styles.collapsedTitle}>Decision</span>
          <div className={styles.sheetControls}>
            {setupButton}
            <button
              ref={reopenRef}
              type="button"
              className={styles.sheetToggle}
              aria-label="Show decision"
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
        aria-modal="true"
        aria-labelledby={headingId}
        data-testid="decision"
        data-modal="true"
        data-preview-avoid={pending ? true : undefined}
        data-decision-kind={mine.kind}
        data-layout={layout ?? undefined}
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
