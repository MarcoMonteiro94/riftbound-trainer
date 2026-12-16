"use client";

/**
 * The chain panel (#116, #474). It shows the items on the chain (top first),
 * who has Priority or Focus, the chain state (Open/Closed, Neutral/Showdown)
 * and the primary button. The button is derived only from the `legalIntents`
 * of the seat the screen plays: passPriority ("Pass"), passFocus ("Pass
 * Focus") or endTurn ("End Turn").
 *
 * Desktop: it sits in the side column. The status lines come first, then the
 * large top card with the cards under it fanned behind, then a strip of 36x50
 * thumbnails in chain order.
 *
 * Phones: a compact floating card over the table (never a modal). It only
 * appears while the chain holds something. The state lines wrap instead of
 * truncating. Tapping the card opens the item list; it starts closed so the
 * board stays visible, and the card itself names the top item.
 *
 * Which seat the screen plays comes from outside (the hot-seat of #123); "You" is that seat.
 */

import { useId, useState } from "react";
import type {
  CardDefinitionMap,
  CardInstanceId,
  ChainItem,
  IntentInput,
  Seat,
} from "@/lib/sim/engine";
import { useDispatch, useLegalIntents, usePendingDecision, useView } from "@/lib/sim/client/react";
import { findCatalogCard } from "@/lib/sim/cards";
import { CardImage } from "@/components/cards";
import { TargetArrow } from "./TargetArrow";
import styles from "./chain-panel.module.css";

export interface ChainPanelProps {
  /** The seat the screen plays now: "You" in the copy. */
  readonly seat: Seat;
  readonly defs: CardDefinitionMap;
}

type MainAction = Extract<IntentInput, { type: "passPriority" | "passFocus" | "endTurn" }>;

const LABELS: Readonly<Record<MainAction["type"], string>> = {
  passPriority: "Pass",
  passFocus: "Pass Focus",
  endTurn: "End Turn",
};

function isMainAction(intent: IntentInput): intent is MainAction {
  return intent.type === "passPriority" || intent.type === "passFocus" || intent.type === "endTurn";
}

/** Primary turn/chain action (End Turn, Pass, Pass Focus), placed on the board. */
export function ChainAction({ seat }: { readonly seat: Seat }) {
  const view = useView(seat);
  const intents = useLegalIntents(seat);
  const dispatch = useDispatch();
  const [error, setError] = useState<string | null>(null);
  const count = view.chain.items.length;
  const intent = intents.find(isMainAction);
  const kind: MainAction["type"] =
    intent?.type ?? (count > 0 ? "passPriority" : view.showdown ? "passFocus" : "endTurn");
  return (
    <div className={styles.actionDock} data-testid="chain-dock">
      <button
        type="button"
        className={styles.action}
        data-testid="chain-action"
        data-kind={kind}
        disabled={!intent}
        onClick={() => {
          if (!intent) return;
          const result = dispatch(intent);
          setError(result.ok ? null : result.error.message);
        }}
      >
        {LABELS[kind]}
      </button>
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
    </div>
  );
}

/** The art of an item's source card, or its name on a plain tile. */
function ItemArt({
  name,
  sizes,
  className,
  depth,
  chainSource,
}: {
  readonly name: string;
  readonly sizes: string;
  readonly className: string | undefined;
  readonly depth?: number;
  /** Marks the element the target arrow starts from. */
  readonly chainSource?: string;
}) {
  const art = findCatalogCard(name)?.imageUrl ?? null;
  return (
    <span
      className={className}
      aria-hidden="true"
      data-depth={depth}
      data-chain-source={chainSource}
    >
      <CardImage
        src={art}
        sizes={sizes}
        fallback={<span className={styles.artFallback}>{name}</span>}
      />
    </span>
  );
}

export function ChainPanel({ seat, defs }: ChainPanelProps) {
  const view = useView(seat);
  const items = view.chain.items;
  const count = items.length;
  // Phones only: the item list opens on demand (desktop always shows it).
  const [open, setOpen] = useState(false);

  const sheetId = useId();
  const pendingDecision = usePendingDecision(seat);
  const [showArrow, setShowArrow] = useState(true);
  const decisionPending = pendingDecision !== null;
  const over = view.status.kind === "finished";
  const who = (player: Seat | null) =>
    player === null ? "None" : player === seat ? "You" : "Opponent";
  const name = (id: CardInstanceId | null | undefined) => {
    const card = id ? view.cards[id] : undefined;
    return card ? (defs[card.defId]?.name ?? "Unknown card") : "Unknown card";
  };
  const sourceName = (item: ChainItem) => (item.sourceId ? name(item.sourceId) : "Game");
  const itemLabel = (item: ChainItem) =>
    item.kind === "ability"
      ? `${sourceName(item)} · ${item.origin === "triggered" ? "Triggered ability" : "Ability"}`
      : name(item.sourceId);
  const targetsOf = (item: ChainItem) => Object.values(item.frame?.targets ?? {}).flat();
  const newestFirst = [...items].reverse();
  const top = newestFirst[0];
  const under = newestFirst.slice(1, 3);
  const topName = top === undefined ? null : itemLabel(top);
  const priorityHolder = over ? null : view.chain.priority;
  const youAct = priorityHolder === seat || (view.showdown?.focus === seat && !over);

  return (
    <section
      className={styles.panel}
      aria-label="Chain"
      data-open={open}
      data-empty={count === 0 ? "true" : undefined}
      data-pending={decisionPending ? "true" : undefined}
    >
      <button
        type="button"
        className={styles.toggle}
        aria-label={open ? "Hide chain" : "Show chain"}
        aria-expanded={open}
        aria-controls={sheetId}
        onClick={() => setOpen(!open)}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          width="12"
          height="12"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          className={styles.chevron}
        >
          {open ? <path d="m6 9 6 6 6-6" /> : <path d="m6 15 6-6 6 6" />}
        </svg>
        <span className={styles.toggleText}>{open ? "Hide chain" : "Show chain"}</span>
      </button>
      {top !== undefined ? (
        <ItemArt
          name={sourceName(top)}
          sizes="36px"
          className={styles.summaryThumb}
          chainSource={top.kind === "card" ? top.id : undefined}
        />
      ) : null}
      <div className={styles.summary}>
        <h2 className={styles.heading}>
          Chain <span className={styles.count}>{count}</span>
        </h2>
        {topName !== null ? (
          decisionPending ? (
            <span className={styles.chip} data-testid="chain-chip">
              Top: {topName}
            </span>
          ) : (
            <span className={styles.summaryName}>{topName}</span>
          )
        ) : null}
        <div className={styles.states}>
          <p
            className={styles.state}
            aria-live="polite"
            data-testid="chain-state"
            data-closed={count > 0 ? "true" : undefined}
          >
            {count > 0 ? "Closed" : "Open"} · {view.showdown ? "Showdown" : "Neutral"}
          </p>
          <p
            className={styles.state}
            aria-live="polite"
            data-testid="chain-priority"
            data-you={youAct ? "true" : undefined}
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              width="10"
              height="10"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              className={styles.stateIcon}
            >
              {youAct ? (
                <>
                  <circle cx="12" cy="12" r="9" />
                  <path d="M12 7v5l3 2" />
                </>
              ) : (
                <path d="m5 12 5 5 9-10" />
              )}
            </svg>
            <span>Priority: {who(priorityHolder)}</span>
            {view.showdown && !over && (
              <span className={styles.focus}> · Focus: {who(view.showdown.focus)}</span>
            )}
          </p>
        </div>
      </div>
      {top !== undefined ? (
        <div className={styles.stage} aria-hidden="true">
          <div className={styles.stageCards}>
            {under
              .slice()
              .reverse()
              .map((item, index) => (
                <ItemArt
                  key={item.id}
                  name={sourceName(item)}
                  sizes="211px"
                  className={`${styles.stageCard} ${styles.stageUnder}`}
                  depth={under.length - index}
                />
              ))}
            <ItemArt
              name={sourceName(top)}
              sizes="211px"
              className={styles.stageCard}
              chainSource={top.kind === "card" ? top.id : undefined}
            />
          </div>
          <div className={styles.stageText}>
            <strong>{topName}</strong>
            <span>
              {who(top.controller)}
              {targetsOf(top).length > 0
                ? ` → ${targetsOf(top)
                    .map((id) => name(id))
                    .join(", ")}`
                : ""}
            </span>
          </div>
        </div>
      ) : null}
      <div id={sheetId} className={styles.sheet}>
        {count > 0 ? (
          <ol aria-label="Chain items" className={styles.items}>
            {newestFirst.map((item, index) => {
              const targets = targetsOf(item);
              return (
                <li
                  key={item.id}
                  className={styles.item}
                  title={itemLabel(item)}
                  data-chain-source={item.kind === "card" ? item.id : undefined}
                >
                  <ItemArt name={sourceName(item)} sizes="36px" className={styles.thumb} />
                  <span className={styles.itemText}>
                    {index === 0 && <span className={styles.top}>Top</span>}
                    <strong className={styles.source}>{itemLabel(item)}</strong>
                    <span>Controller: {who(item.controller)}</span>
                    <span>
                      Targets: {targets.length ? targets.map((id) => name(id)).join(", ") : "None"}
                    </span>
                  </span>
                  {index === 0 && targets.length > 0 ? (
                    <button
                      type="button"
                      className={styles.targetButton}
                      aria-label={`Show target arrow for ${name(item.sourceId)}`}
                      aria-pressed={showArrow}
                      onClick={() => setShowArrow((show) => !show)}
                    >
                      <svg
                        aria-hidden="true"
                        viewBox="0 0 24 24"
                        width="14"
                        height="14"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                      >
                        <circle cx="12" cy="12" r="8" />
                        <circle cx="12" cy="12" r="1" />
                        <path d="M12 4v3M12 17v3M4 12h3M17 12h3" />
                      </svg>
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ol>
        ) : (
          <p className={styles.muted}>Nothing on the chain.</p>
        )}
      </div>
      <TargetArrow seat={seat} show={showArrow} />
    </section>
  );
}
