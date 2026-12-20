"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from "react";
import { createPortal } from "react-dom";
import { CardImage } from "@/components/cards";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { cardArtChoices, type CatalogCard, type PrintArtOption } from "@/lib/sim/cards";
import styles from "./card-art-panel.module.css";

const TYPE_NAMES: Record<string, string> = {
  unit: "Unit",
  gear: "Gear",
  spell: "Spell",
  rune: "Rune",
  battlefield: "Battlefield",
  legend: "Legend",
};

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const ZOOM_MIN = 80;
const ZOOM_MAX = 140;
const ZOOM_STEP = 15;

function subtypeLine(card: CatalogCard): string {
  const parts: string[] = [TYPE_NAMES[card.type] ?? capitalize(card.type)];
  if (card.domains.length > 0)
    parts.push(card.domains.map((domain) => capitalize(domain)).join("/"));
  if (card.energyCost !== null) parts.push(`${card.energyCost} Energy`);
  if (card.might !== null) parts.push(`${card.might} Might`);
  return parts.join(" · ");
}

function printMeta(option: PrintArtOption): string {
  return [`${option.set} ${option.number}`, option.rarity, option.artist]
    .filter((part): part is string => part !== null && part !== undefined && part !== "")
    .join(" · ");
}

export interface CardArtPanelProps {
  readonly cardName: string;
  readonly card: CatalogCard | null;
  readonly selectedPrintId: string | undefined;
  readonly deckName: string;
  readonly altCount: number;
  readonly onSelect: (printId: string | null) => void;
  readonly onResetAll: () => void;
  readonly onClose: () => void;
}

/** Painel de alt art oficial do editor (Opção A #1019): impressões, zoom e reset. */
export function CardArtPanel({
  cardName,
  card,
  selectedPrintId,
  deckName,
  altCount,
  onSelect,
  onResetAll,
  onClose,
}: CardArtPanelProps) {
  const titleId = useId();
  const zoomTitleId = useId();
  const [zoomOpen, setZoomOpen] = useState(false);
  const [zoomLevel, setZoomLevel] = useState(100);
  const [confirmReset, setConfirmReset] = useState(false);
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  const zoomCloseRef = useRef<HTMLButtonElement>(null);
  const zoomDialogRef = useRef<HTMLDivElement>(null);
  const radioGroupRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!mounted || !zoomOpen) return;
    zoomCloseRef.current?.focus();
    const inerted: HTMLElement[] = [];
    for (const child of Array.from(document.body.children)) {
      if (!(child instanceof HTMLElement)) continue;
      if (child.hasAttribute("data-zoom-portal")) continue;
      if (!child.inert) {
        child.inert = true;
        inerted.push(child);
      }
    }
    return () => {
      for (const child of inerted) child.inert = false;
    };
  }, [mounted, zoomOpen]);

  if (card === null) {
    return (
      <section className={styles.panel} aria-label="Card art" data-testid="card-art-panel">
        <div className={styles.head}>
          <div>
            <h2 id={titleId} className={styles.title}>
              Card art — {cardName}
            </h2>
            <p className={styles.loading} role="status">
              Loading card art…
            </p>
          </div>
          <button
            type="button"
            className={styles.iconButton}
            aria-label="Close card art"
            onClick={onClose}
          >
            ×
          </button>
        </div>
      </section>
    );
  }

  const choices = cardArtChoices(card);
  const selectedAlt =
    choices.alternates.find(
      (option) =>
        option.printId === selectedPrintId || option.printIds.includes(selectedPrintId ?? ""),
    ) ?? null;
  const selected = selectedAlt ?? choices.default;
  const options = [choices.default, ...choices.alternates];
  const hasAlternates = choices.alternates.length > 0;
  const zoomOption = selectedAlt ?? choices.alternates[0] ?? choices.default;
  const isDefaultSelected = selectedAlt === null;

  const moveRadio = (event: React.KeyboardEvent, index: number) => {
    if (!["ArrowDown", "ArrowRight", "ArrowUp", "ArrowLeft", "Home", "End"].includes(event.key)) {
      return;
    }
    event.preventDefault();
    let next = index;
    if (event.key === "Home") next = 0;
    else if (event.key === "End") next = options.length - 1;
    else if (event.key === "ArrowDown" || event.key === "ArrowRight")
      next = (index + 1) % options.length;
    else next = (index - 1 + options.length) % options.length;
    const buttons = radioGroupRef.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]');
    const target = buttons?.[next];
    if (!target) return;
    target.focus();
    const option = options[next]!;
    onSelect(option.isDefault ? null : option.printId);
  };

  return (
    <section
      className={styles.panel}
      aria-labelledby={titleId}
      data-testid="card-art-panel"
      data-card-name={card.name}
      data-selected-print={selected.printId}
    >
      <div className={styles.head}>
        <div className={styles.headText}>
          <h2 id={titleId} className={styles.title}>
            Card art — {card.name}
          </h2>
          <p className={styles.subtitle}>{subtypeLine(card)}</p>
        </div>
        <button
          type="button"
          className={styles.iconButton}
          aria-label="Close card art"
          onClick={onClose}
        >
          ×
        </button>
      </div>

      {hasAlternates ? (
        <>
          <div
            ref={radioGroupRef}
            role="radiogroup"
            aria-label="Printings"
            className={styles.options}
          >
            {options.map((option, index) => {
              const checked = option.isDefault
                ? isDefaultSelected
                : selectedAlt?.printId === option.printId;
              return (
                <button
                  key={option.printId}
                  type="button"
                  role="radio"
                  aria-checked={checked}
                  tabIndex={checked ? 0 : -1}
                  className={styles.option}
                  data-print-id={option.printId}
                  onClick={() => onSelect(option.isDefault ? null : option.printId)}
                  onKeyDown={(event) => moveRadio(event, index)}
                >
                  <span className={styles.optionArt}>
                    <CardImage
                      src={option.artUrl}
                      sizes="96px"
                      frameClassName={styles.artFrame}
                      fallback={<span className={styles.artFallback}>{card.name}</span>}
                    />
                  </span>
                  <span className={styles.optionText}>
                    <b>{option.label}</b>
                    <span>{printMeta(option)}</span>
                    <span className={option.isDefault ? styles.badge : styles.badgeAlt}>
                      {option.badge}
                    </span>
                  </span>
                  {checked ? (
                    <span className={styles.check} aria-hidden="true">
                      ✓
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
          <div className={styles.previewBig}>
            <div className={styles.previewArt}>
              <CardImage
                src={selected.artUrl}
                sizes="196px"
                frameClassName={styles.bigFrame}
                fallback={<span className={styles.artFallback}>{card.name}</span>}
              />
            </div>
            <div className={styles.previewMeta}>
              <span className={styles.chip}>
                {selected.set} {selected.number}
              </span>
              <span className={styles.chip}>Full card · 5:7</span>
              {selected.rarity ? <span className={styles.chip}>{selected.rarity}</span> : null}
            </div>
            <p className={styles.previewNote}>
              Full official card image: name, cost and Might stay in their printed places; the table
              overlays stay unchanged.
            </p>
          </div>
          <div className={styles.actions}>
            <button type="button" className={styles.secondary} onClick={() => setZoomOpen(true)}>
              Zoom
            </button>
            <button
              type="button"
              className={styles.secondary}
              aria-disabled={isDefaultSelected}
              onClick={() => {
                if (!isDefaultSelected) onSelect(null);
              }}
            >
              Use default printing
            </button>
            <button
              type="button"
              className={styles.secondary}
              aria-disabled={altCount === 0}
              onClick={() => {
                if (altCount > 0) setConfirmReset(true);
              }}
            >
              Reset alt arts
            </button>
            <button type="button" className={styles.secondary} onClick={onClose}>
              Done
            </button>
          </div>
        </>
      ) : (
        <div className={styles.noAlt} data-testid="no-alternate-art">
          <div className={styles.previewArt}>
            <CardImage
              src={choices.default.artUrl}
              sizes="196px"
              frameClassName={styles.bigFrame}
              fallback={<span className={styles.artFallback}>{card.name}</span>}
            />
          </div>
          <span className={styles.badge}>No alternate art</span>
          <p className={styles.previewNote}>
            {card.name} has one official printing ({choices.default.set} {choices.default.number} ·{" "}
            {choices.default.rarity ?? "Common"}). It always uses the default printing.
          </p>
          <div className={styles.actions}>
            <button type="button" className={styles.secondary} onClick={onClose}>
              Done
            </button>
          </div>
        </div>
      )}

      {confirmReset && mounted
        ? createPortal(
            <ConfirmDialog
              title="Reset alternate arts?"
              onCancel={() => setConfirmReset(false)}
              onConfirm={() => {
                setConfirmReset(false);
                onResetAll();
              }}
              cancelLabel="Cancel"
              confirmLabel="Reset alt arts"
              confirmTestId="confirm-reset-alt-arts"
              cancelTestId="cancel-reset-alt-arts"
            >
              <p>
                Every card in {deckName || "this deck"} returns to its default printing. Your
                playmat and card back are not changed.
              </p>
            </ConfirmDialog>,
            document.body,
          )
        : null}

      {zoomOpen && mounted
        ? createPortal(
            <div
              className={styles.zoomBackdrop}
              data-zoom-portal
              onMouseDown={(event) => {
                if (event.target === event.currentTarget) setZoomOpen(false);
              }}
            >
              <div
                ref={zoomDialogRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby={zoomTitleId}
                className={styles.zoomDialog}
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    event.preventDefault();
                    setZoomOpen(false);
                  }
                }}
              >
                <h2 id={zoomTitleId} className={styles.zoomTitle}>
                  Compare printings — {card.name}
                </h2>
                <div className={styles.zoomColumns}>
                  <div className={styles.zoomColumn}>
                    <span className={styles.zoomLabel}>
                      Default · {choices.default.set} {choices.default.number}
                    </span>
                    <div
                      className={styles.zoomCard}
                      style={{ "--zoom-scale": zoomLevel / 100 } as CSSProperties}
                    >
                      <CardImage
                        src={choices.default.artUrl}
                        sizes="240px"
                        frameClassName={styles.zoomFrame}
                        fallback={<span className={styles.artFallback}>{card.name}</span>}
                      />
                    </div>
                  </div>
                  <div className={styles.zoomColumn}>
                    <span className={styles.zoomLabel}>
                      Alternate art · {zoomOption.set} {zoomOption.number}
                    </span>
                    <div
                      className={styles.zoomCard}
                      style={{ "--zoom-scale": zoomLevel / 100 } as CSSProperties}
                    >
                      <CardImage
                        src={zoomOption.artUrl}
                        sizes="240px"
                        frameClassName={styles.zoomFrame}
                        fallback={<span className={styles.artFallback}>{card.name}</span>}
                      />
                    </div>
                  </div>
                </div>
                <div className={styles.zoomControls}>
                  <button
                    type="button"
                    className={styles.secondary}
                    aria-label="Zoom out"
                    aria-disabled={zoomLevel <= ZOOM_MIN}
                    onClick={() => setZoomLevel((level) => Math.max(ZOOM_MIN, level - ZOOM_STEP))}
                  >
                    −
                  </button>
                  <span
                    role="status"
                    aria-live="polite"
                    className={styles.zoomLevel}
                    data-testid="zoom-level"
                  >
                    {zoomLevel}%
                  </span>
                  <button
                    type="button"
                    className={styles.secondary}
                    aria-label="Zoom in"
                    aria-disabled={zoomLevel >= ZOOM_MAX}
                    onClick={() => setZoomLevel((level) => Math.min(ZOOM_MAX, level + ZOOM_STEP))}
                  >
                    +
                  </button>
                  <span className={styles.chip}>Full card · 5:7</span>
                </div>
                <div className={styles.actions}>
                  <button
                    ref={zoomCloseRef}
                    type="button"
                    className={styles.secondary}
                    onClick={() => setZoomOpen(false)}
                  >
                    Close
                  </button>
                  <button
                    type="button"
                    className={styles.primary}
                    data-testid="use-alternate-art"
                    onClick={() => {
                      onSelect(zoomOption.printId);
                      setZoomOpen(false);
                    }}
                  >
                    Use alternate art
                  </button>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </section>
  );
}
