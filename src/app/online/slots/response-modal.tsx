"use client";

/**
 * #992: superfície da janela de resposta online (Opção A de #989) + o pill de
 * reabertura no fluxo da mesa. O provedor deriva a janela só da view projetada
 * do assento e dos intents legais dele (`deriveResponseWindow`), guarda a chave
 * minimizada por controller (memória de sessão; nunca storage) e renderiza o
 * modal num portal para `document.body`, deixando a mesa `inert`/`aria-hidden`.
 * O diálogo mostra a carta/ação do oponente, as respostas legais com custo e
 * "Payable", o primário explícito "Respond with …", o Pass neutro por extenso e
 * zoom nas cartas pelo mesmo diálogo grande de `CardPreview` (#241/#981).
 */

import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Seat } from "@/lib/sim/engine";
import type { MatchClocks } from "@/lib/sim/online";
import type { ConnectionStatus } from "@/lib/sim/online/connection";
import {
  useDispatch,
  useLegalIntents,
  useMatchClocks,
  useMatchController,
  useView,
} from "@/lib/sim/client/react";
import {
  deriveResponseWindow,
  responsePassHint,
  responsePassLabel,
  responseReopenLabel,
  responseRespondLabel,
  responseTopNoun,
  responseTypeLine,
  type ResponseOption,
  type ResponseTop,
  type ResponseWindow,
} from "@/lib/sim/client/online/response-window";
import { findCatalogCard, parseRulesLine, type RulesSymbol } from "@/lib/sim/cards";
import { CardImage, RulesText, useCardPreview, type PreviewCard } from "@/components/cards";
import { catalogPreview } from "@/components/cards/catalog-preview";
import { possessive } from "@/components/table/opponent-name";
import {
  useResponseWindow,
  ResponseWindowContextProvider,
  type ResponseWindowHandle,
} from "@/components/table/response-window-context";
import { formatClock } from "./online-plates";
import { ShortcutKey } from "@/components/table/ShortcutKey";
import { shortcutAriaKeys } from "@/components/table/shortcuts";
import styles from "./response-modal.module.css";

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const DOMAIN_LABELS: Readonly<Record<string, string>> = {
  fury: "Fury",
  calm: "Calm",
  mind: "Mind",
  body: "Body",
  chaos: "Chaos",
  order: "Order",
};

/** Minimized window key by controller: survives re-renders/remounts of the same seat, never storage. */
const dismissedByController = new WeakMap<object, string>();

export interface OnlineResponseProviderProps {
  readonly seat: Seat;
  readonly opponentName: string;
  readonly connection: ConnectionStatus;
  readonly clocks: MatchClocks;
  readonly pendingIntent: boolean;
  readonly children?: ReactNode;
}

/**
 * Online-only provider: derives the response window for `seat` from its
 * projected view and own legal intents, provides it to the board (ChainAction,
 * PriorityNotice) and mounts the modal or the reopen pill.
 */
export function OnlineResponseProvider({
  seat,
  opponentName,
  connection,
  clocks,
  pendingIntent,
  children,
}: OnlineResponseProviderProps) {
  const controller = useMatchController();
  const view = useView(seat);
  const legalIntents = useLegalIntents(seat);
  const response = deriveResponseWindow({
    seat,
    view,
    legalIntents,
    defs: controller.defs,
  });
  const [dismissed, setDismissed] = useState<{
    readonly controller: unknown;
    readonly key: string | null;
  }>(() => ({ controller, key: dismissedByController.get(controller) ?? null }));
  const minimizedKey =
    dismissed.controller === controller
      ? dismissed.key
      : (dismissedByController.get(controller) ?? null);
  const open = response !== null && response.key !== minimizedKey;

  const minimize = useCallback(() => {
    if (response === null) return;
    dismissedByController.set(controller, response.key);
    setDismissed({ controller, key: response.key });
  }, [controller, response]);

  const reopen = useCallback(() => {
    dismissedByController.delete(controller);
    setDismissed({ controller, key: null });
  }, [controller]);

  const currentKey = response?.key ?? null;
  const lastKey = useRef<string | null>(null);
  useEffect(() => {
    if (currentKey === null) {
      if (lastKey.current !== null) {
        dismissedByController.delete(controller);
        setDismissed((current) =>
          current.controller === controller && current.key !== null
            ? { controller, key: null }
            : current,
        );
      }
      lastKey.current = null;
      return;
    }
    lastKey.current = currentKey;
  }, [currentKey, controller]);

  const handle = useMemo<ResponseWindowHandle>(
    () => ({
      window: response,
      open,
      minimized: response !== null && !open,
      minimize,
      reopen,
    }),
    [response, open, minimize, reopen],
  );

  return (
    <ResponseWindowContextProvider value={handle}>
      {children}
      {open && response !== null ? (
        <ResponseDialog
          key={response.key}
          window={response}
          opponentName={opponentName}
          connection={connection}
          clocks={clocks}
          pendingIntent={pendingIntent}
          onMinimize={minimize}
        />
      ) : null}
    </ResponseWindowContextProvider>
  );
}

interface ResponseClock {
  readonly label: string;
  readonly aria: string;
  readonly muted: boolean;
}

function useResponseClock(
  clocks: MatchClocks,
  seat: Seat,
  connection: ConnectionStatus,
): ResponseClock {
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

/** The reopen pill in the board flow (never an overlay), shown only while minimized. */
export function ResponseReopenSlot({ connection }: { readonly connection: ConnectionStatus }) {
  const response = useResponseWindow();
  const clocks = useMatchClocks();
  const pillRef = useRef<HTMLButtonElement>(null);
  const minimized = response?.minimized === true;
  useEffect(() => {
    if (minimized) pillRef.current?.focus({ preventScroll: true });
  }, [minimized]);
  const seat = response?.window?.seat ?? "p1";
  const clock = useResponseClock(clocks, seat, connection);
  if (response === null || response.window === null || !response.minimized) return null;
  const window = response.window;
  return (
    <div className={styles.reopenBar} data-testid="response-reopen-bar">
      <button
        ref={pillRef}
        type="button"
        className={styles.pill}
        data-testid="response-pill"
        aria-haspopup="dialog"
        aria-expanded="false"
        aria-label={`${responseReopenLabel(window.top)}. ${clock.aria}. Open response dialog.`}
        onClick={response.reopen}
      >
        <AlertIcon />
        <span>{responseReopenLabel(window.top)}</span>
        <span
          className={styles.pillTimer}
          data-muted={clock.muted ? "true" : undefined}
          aria-hidden="true"
        >
          {clock.label}
        </span>
      </button>
      <p className={styles.pillHint}>Your Priority · Chain {window.chainSize}</p>
    </div>
  );
}

interface ResponseDialogProps {
  readonly window: ResponseWindow;
  readonly opponentName: string;
  readonly connection: ConnectionStatus;
  readonly clocks: MatchClocks;
  readonly pendingIntent: boolean;
  readonly onMinimize: () => void;
}

function ResponseDialog({
  window: response,
  opponentName,
  connection,
  clocks,
  pendingIntent,
  onMinimize,
}: ResponseDialogProps) {
  const dispatch = useDispatch();
  const baseId = useId();
  const titleId = `${baseId}-title`;
  const descId = `${baseId}-desc`;
  const dialogRef = useRef<HTMLElement>(null);
  const setDialogNode = useCallback((node: HTMLElement | null) => {
    dialogRef.current = node;
    if (node !== null && !node.hasAttribute("data-opened-at")) {
      node.setAttribute("data-opened-at", String(Date.now()));
    }
  }, []);
  const [selectedKey, setSelectedKey] = useState<string | null>(
    () => response.responses[0]?.key ?? null,
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const selected =
    response.responses.find((option) => option.key === selectedKey) ??
    response.responses[0] ??
    null;
  if (selected !== null && selected.key !== selectedKey) setSelectedKey(selected.key);
  const clock = useResponseClock(clocks, response.seat, connection);
  const reconnecting = connection !== "connected";
  const actionsDisabled = reconnecting || busy || pendingIntent;
  const topPreview = catalogPreview(response.top.name);
  const topRules = topPreview?.rulesText ?? [];
  const topTypeLine =
    response.top.kind === "ability"
      ? response.top.abilityOrigin === "triggered"
        ? "Triggered ability"
        : "Ability"
      : (topPreview?.typeLine ?? responseTypeLine(response.top.type));
  const domainLabels = response.top.domains.map((domain) => DOMAIN_LABELS[domain] ?? domain);
  const meta = [domainLabels.join(", ") || null, topTypeLine, response.top.cost]
    .filter((part): part is string => part !== null && part !== "")
    .join(" · ");
  const headSub = [meta, `${opponentName} has the Chain`].filter((part) => part !== "").join(" · ");
  const kicker = `Respond to ${possessive(opponentName)} ${responseTopNoun(response.top)}`;
  const passHint = responsePassHint(response.top);

  // Initial focus: the selected legal response, never Pass.
  useEffect(() => {
    const root = dialogRef.current;
    if (root === null) return;
    const target = root.querySelector<HTMLButtonElement>(
      '[data-testid="response-option"][aria-pressed="true"]',
    );
    (target ?? root.querySelector<HTMLButtonElement>(FOCUSABLE))?.focus({ preventScroll: true });
  }, []);

  // While the dialog is open the table behind is inert and hidden from AT.
  useEffect(() => {
    const main = document.querySelector<HTMLElement>('[data-testid="match-table"]');
    if (main === null) return;
    const hadInert = main.hasAttribute("inert");
    const previousAriaHidden = main.getAttribute("aria-hidden");
    main.setAttribute("inert", "");
    main.setAttribute("aria-hidden", "true");
    return () => {
      if (!hadInert) main.removeAttribute("inert");
      if (previousAriaHidden === null) main.removeAttribute("aria-hidden");
      else main.setAttribute("aria-hidden", previousAriaHidden);
    };
  }, []);

  // Escape minimizes (never passes); Tab stays inside the dialog. While the
  // large card preview is open, it owns Escape and focus.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (document.querySelector('[data-testid="card-preview-backdrop"]') !== null) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onMinimize();
        return;
      }
      if (event.key !== "Tab") return;
      const root = dialogRef.current;
      if (root === null) return;
      const items = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (element) => !element.hasAttribute("disabled") && element.tabIndex !== -1,
      );
      if (items.length === 0) return;
      const first = items[0]!;
      const last = items[items.length - 1]!;
      const active = document.activeElement;
      if (event.shiftKey) {
        if (active === first || !root.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || !root.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onMinimize]);

  const respond = () => {
    if (selected === null || actionsDisabled) return;
    setBusy(true);
    setError(null);
    const result = dispatch(selected.intent);
    if (!result.ok) {
      setBusy(false);
      setError(`Couldn't respond: ${result.error.message}`);
    }
  };

  const pass = () => {
    if (response.passIntent === null || actionsDisabled) return;
    setBusy(true);
    setError(null);
    const result = dispatch(response.passIntent);
    if (!result.ok) {
      setBusy(false);
      setError(`Couldn't pass: ${result.error.message}`);
    }
  };

  if (typeof document === "undefined") return null;

  const layer = (
    <div
      className={styles.layer}
      data-testid="response-layer"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) event.preventDefault();
      }}
    >
      <section
        ref={setDialogNode}
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        data-testid="response-dialog"
      >
        <div className={styles.head}>
          <div className={styles.headCopy}>
            <p className={styles.kicker}>{kicker}</p>
            <h2 id={titleId} className={styles.headTitle}>
              {response.top.name}
            </h2>
            {response.top.moves === null ? null : (
              <p className={styles.headSub} data-testid="response-moves">
                {response.top.moves}
              </p>
            )}
            <p className={styles.headSub}>{headSub}</p>
          </div>
          <div className={styles.headTools}>
            <span
              className={styles.timer}
              data-muted={clock.muted ? "true" : undefined}
              role="timer"
              aria-label={clock.aria}
              data-testid="response-timer"
            >
              {clock.muted ? null : <ClockIcon />}
              {clock.label}
            </span>
            <button
              type="button"
              className={styles.minimize}
              data-testid="response-minimize"
              aria-label="View the board without passing"
              onClick={onMinimize}
            >
              <EyeIcon />
              <span>View board</span>
            </button>
          </div>
        </div>
        <div className={styles.body}>
          <div className={styles.actionCol}>
            <ResponseTopCard top={response.top} preview={topPreview} />
            <p className={styles.cardMeta}>{meta}</p>
          </div>
          <div className={styles.choices}>
            {reconnecting ? (
              <p className={styles.reconnect} role="status" data-testid="response-reconnect">
                <AlertIcon />
                <span>Reconnecting… Actions are paused until the table reconnects.</span>
              </p>
            ) : null}
            <div id={descId} className={styles.rule} data-testid="response-rule">
              {topRules.length > 0 ? (
                <RulesText lines={topRules} />
              ) : (
                <p className={styles.ruleMuted}>No printed rules.</p>
              )}
            </div>
            <p className={styles.sectionLabel}>You can respond with</p>
            <div className={styles.list} role="group" aria-label="Legal responses">
              {response.responses.map((option) => (
                <ResponseRow
                  key={option.key}
                  option={option}
                  selected={option.key === selected?.key}
                  onSelect={() => {
                    setSelectedKey(option.key);
                    setError(null);
                  }}
                />
              ))}
            </div>
          </div>
        </div>
        <div className={styles.footer}>
          <button
            type="button"
            className={styles.primary}
            data-testid="response-primary"
            disabled={actionsDisabled || selected === null}
            onClick={respond}
          >
            <BoltIcon />
            <span>{responseRespondLabel(selected?.name ?? "")}</span>
          </button>
          <span className={styles.passWrap}>
            <button
              type="button"
              className={styles.pass}
              data-testid="response-pass"
              aria-keyshortcuts={shortcutAriaKeys("main")}
              disabled={actionsDisabled || response.passIntent === null}
              onClick={pass}
            >
              {responsePassLabel(response.top)}
              <ShortcutKey shortcut="main" />
            </button>
          </span>
          <p className={styles.passHint} data-testid="response-pass-hint">
            {passHint}
          </p>
          {error !== null ? (
            <p className={styles.error} role="alert" data-testid="response-error">
              {error}
            </p>
          ) : null}
        </div>
      </section>
    </div>
  );
  return createPortal(layer, document.body);
}

function ResponseTopCard({
  top,
  preview,
}: {
  readonly top: ResponseTop;
  readonly preview: PreviewCard | null;
}) {
  const { bind, portal } = useCardPreview(preview, { clickToOpen: true, hover: false });
  const name = preview?.name ?? top.name;
  const art = (
    <CardImage
      src={preview?.imageUrl ?? null}
      sizes="132px"
      priority
      landscape={preview?.landscape}
      frameClassName={styles.artFill}
      fallback={<span className={styles.artFallback}>{top.name}</span>}
    />
  );
  return (
    <>
      {preview !== null ? (
        <button
          type="button"
          className={styles.artButton}
          data-testid="response-top-card"
          data-landscape={preview.landscape ? "true" : undefined}
          aria-haspopup="dialog"
          aria-label={`Zoom ${name}`}
          title={`Zoom ${name}`}
          {...bind}
        >
          {art}
          <span className={styles.zoomBadge} aria-hidden="true">
            <ExpandIcon />
          </span>
        </button>
      ) : (
        <span className={styles.artStatic} role="img" aria-label={name}>
          {art}
        </span>
      )}
      {portal}
    </>
  );
}

function ResponseRow({
  option,
  selected,
  onSelect,
}: {
  readonly option: ResponseOption;
  readonly selected: boolean;
  readonly onSelect: () => void;
}) {
  const preview = catalogPreview(option.name);
  const { bind, portal } = useCardPreview(preview, { clickToOpen: true, hover: false });
  const summary = responseSummary(option.name);
  const art = (
    <CardImage
      src={preview?.imageUrl ?? null}
      sizes="28px"
      landscape={preview?.landscape}
      frameClassName={styles.artFill}
      fallback={<span className={styles.rowArtFallback}>{option.name.slice(0, 1)}</span>}
    />
  );
  const timing = option.timing ?? (option.kind === "ability" ? "Ability" : null);
  const meta = [timing, option.cost]
    .filter((part): part is string => part !== null && part !== "")
    .join(" · ");
  return (
    <div
      className={styles.row}
      data-selected={selected ? "true" : undefined}
      data-response-key={option.key}
    >
      {preview !== null ? (
        <button
          type="button"
          className={styles.rowZoom}
          data-testid="response-option-zoom"
          data-card-name={option.name}
          aria-haspopup="dialog"
          aria-label={`Zoom ${option.name}`}
          title={`Zoom ${option.name}`}
          {...bind}
        >
          <span className={styles.rowArt} data-landscape={preview.landscape ? "true" : undefined}>
            {art}
            <span className={styles.rowZoomBadge} aria-hidden="true">
              <ExpandIcon size={9} />
            </span>
          </span>
        </button>
      ) : (
        <span className={styles.rowZoomStatic} aria-hidden="true">
          <span className={styles.rowArt}>{art}</span>
        </span>
      )}
      <button
        type="button"
        className={styles.rowSelect}
        data-testid="response-option"
        data-card-name={option.name}
        data-response-option={option.key}
        aria-pressed={selected}
        onClick={onSelect}
      >
        <span className={styles.rowCopy}>
          <span className={styles.rowName}>{option.name}</span>
          <span className={styles.rowMeta}>{meta}</span>
          {summary !== null ? <span className={styles.rowSummary}>{summary}</span> : null}
        </span>
        <span className={styles.rowCost}>Payable</span>
        <span className={styles.rowCheck} aria-hidden="true">
          <CheckIcon />
        </span>
      </button>
      {portal}
    </div>
  );
}

function symbolText(symbol: RulesSymbol): string {
  switch (symbol.type) {
    case "might":
      return "Might";
    case "exhaust":
      return "Exhaust";
    case "arrow":
      return "then";
    case "energy":
      return `${symbol.amount} Energy`;
    case "rune":
      return symbol.domain === "rainbow"
        ? "Power"
        : `${DOMAIN_LABELS[symbol.domain] ?? symbol.domain} Rune`;
  }
}

function rulesLineText(line: string): string {
  return parseRulesLine(line)
    .map((segment) => {
      if (segment.kind === "text") return segment.text;
      if (segment.kind === "keyword") return segment.text;
      return symbolText(segment.symbol);
    })
    .join("")
    .replace(/\s+/g, " ")
    .trim();
}

function responseSummary(name: string): string | null {
  const card = findCatalogCard(name);
  if (card === undefined || card.rulesText.length === 0) return null;
  const effectLines = card.rulesText.filter((line) => {
    const text = line.trim();
    return !/^\[(Reaction|Action)\]/i.test(text) && !/^\[[^\]]+\]$/.test(text);
  });
  const line = effectLines[0] ?? card.rulesText[0]!;
  const text = rulesLineText(line);
  if (text === "") return null;
  const firstSentence = text.split(/(?<=\.)\s+/)[0] ?? text;
  return firstSentence;
}

function AlertIcon() {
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
    >
      <path d="M12 3 2.5 20h19L12 3Z" />
      <path d="M12 9v4M12 17h.01" />
    </svg>
  );
}

function BoltIcon() {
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
    >
      <path d="M13 2 4 14h6l-1 8 9-12h-6l1-8Z" />
    </svg>
  );
}

function EyeIcon() {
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
    >
      <path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function ClockIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      width="12"
      height="12"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}

function ExpandIcon({ size = 12 }: { readonly size?: number }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M15 3h6v6M21 3l-7 7M9 21H3v-6M3 21l7-7" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      width="11"
      height="11"
      fill="none"
      stroke="currentColor"
      strokeWidth="3"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="m5 12 4 4L19 6" />
    </svg>
  );
}
