"use client";

/**
 * O painel da chain (#116): os itens da chain, topo primeiro, quem tem
 * Priority/Focus, o estado (Open/Closed, Neutral/Showdown) e o botão
 * principal, derivado só dos `legalIntents` do assento que a tela joga:
 * passPriority ("Pass"), passFocus ("Pass Focus") ou endTurn ("End Turn").
 * Também fora do Main Phase (triggers do turn walk, #163) o botão segue o
 * intent legal. No celular a lista é uma folha recolhível que abre sozinha
 * quando a chain deixa de estar vazia; a partir de 900px fica sempre aberta.
 * Qual assento a tela joga vem de fora (o hot-seat da #123); "You" é ele.
 */

import { useId, useState } from "react";
import type { CardDefinitionMap, CardInstanceId, IntentInput, Seat } from "@/lib/sim/engine";
import { useDispatch, useLegalIntents, usePendingDecision, useView } from "@/lib/sim/client/react";
import { findCatalogCard } from "@/lib/sim/cards";
import { CardImage } from "@/components/cards";
import { TargetArrow } from "./TargetArrow";
import styles from "./chain-panel.module.css";

export interface ChainPanelProps {
  /** O assento que a tela joga agora: "You" nos textos. */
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

export function ChainPanel({ seat, defs }: ChainPanelProps) {
  const view = useView(seat);
  const items = view.chain.items;
  const count = items.length;
  // A folha abre sozinha sempre que a chain cresce (um item novo, inclusive
  // a resposta do oponente); fora isso o jogador recolhe ou abre à vontade
  // (estado ajustado no render).
  const [open, setOpen] = useState(count > 0);
  const [seenCount, setSeenCount] = useState(count);
  if (seenCount !== count) {
    setSeenCount(count);
    if (count > seenCount) setOpen(true);
  }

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
  const topItem = items.at(-1);
  const topName =
    topItem === undefined
      ? null
      : topItem.kind === "ability"
        ? `${name(topItem.sourceId)} · ${topItem.origin === "triggered" ? "Triggered ability" : "Ability"}`
        : name(topItem.sourceId);

  return (
    <section
      className={styles.panel}
      aria-label="Chain"
      data-open={open}
      data-pending={decisionPending ? "true" : undefined}
    >
      <div className={styles.header}>
        <h2 className={styles.heading}>
          Chain <span className={styles.count}>{count}</span>
        </h2>
        {decisionPending && topName !== null ? (
          <span className={styles.chip} data-testid="chain-chip">
            Top: {topName}
          </span>
        ) : null}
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
            width="16"
            height="16"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            {open ? <path d="m6 9 6 6 6-6" /> : <path d="m9 6 6 6-6 6" />}
          </svg>
          <span className={styles.toggleText}>{open ? "Hide chain" : "Show chain"}</span>
        </button>
      </div>
      <div className={styles.states}>
        <p className={styles.state} aria-live="polite" data-testid="chain-state">
          {count > 0 ? "Closed" : "Open"} · {view.showdown ? "Showdown" : "Neutral"}
        </p>
        <p className={styles.state} aria-live="polite" data-testid="chain-priority">
          Priority: {over ? "None" : who(view.chain.priority)}
          {view.showdown && !over && <> · Focus: {who(view.showdown.focus)}</>}
        </p>
      </div>
      <div id={sheetId} className={styles.sheet}>
        {count > 0 ? (
          <ol aria-label="Chain items" className={styles.items}>
            {[...items].reverse().map((item, index) => {
              const targets = Object.values(item.frame?.targets ?? {}).flat();
              const sourceCard = item.sourceId ? view.cards[item.sourceId] : undefined;
              const sourceDef = sourceCard ? defs[sourceCard.defId] : undefined;
              const art =
                item.kind === "card" && sourceDef
                  ? (findCatalogCard(sourceDef.name)?.imageUrl ?? null)
                  : null;
              return (
                <li
                  key={item.id}
                  className={styles.item}
                  data-chain-source={item.kind === "card" ? item.id : undefined}
                >
                  {item.kind === "card" ? (
                    <span className={styles.chainThumb} aria-hidden="true">
                      {art !== null ? (
                        <CardImage
                          src={art}
                          sizes="36px"
                          fallback={<span>{sourceDef?.name}</span>}
                        />
                      ) : (
                        <span>{sourceDef?.name ?? ""}</span>
                      )}
                    </span>
                  ) : null}
                  <div className={styles.itemBody}>
                    {index === 0 && <span className={styles.top}>Top</span>}
                    <strong className={styles.source}>
                      {item.kind === "ability"
                        ? `${item.sourceId ? name(item.sourceId) : "Game"} · ${item.origin === "triggered" ? "Triggered ability" : "Ability"}`
                        : name(item.sourceId)}
                    </strong>
                    <span>Controller: {who(item.controller)}</span>
                    <span>
                      Targets: {targets.length ? targets.map((id) => name(id)).join(", ") : "None"}
                    </span>
                  </div>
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
