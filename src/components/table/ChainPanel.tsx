"use client";

/**
 * O painel da chain (#116): os itens da chain, topo primeiro, quem tem
 * Priority/Focus, o estado (Open/Closed, Neutral/Showdown) e o botão
 * principal, derivado só dos `legalIntents` do assento que a tela joga:
 * passPriority ("Pass"), passFocus ("Pass Focus") ou endTurn ("End Turn").
 * Também fora do Main Phase (triggers do turn walk, #163) o botão segue o
 * intent legal. No celular a lista é uma folha recolhível que abre sozinha
 * quando a chain deixa de estar vazia; a partir de 900px fica sempre aberta.
 */

import { useId, useState } from "react";
import type { CardDefinitionMap, CardInstanceId, IntentInput, Seat } from "@/lib/sim/engine";
import { useDispatch, useLegalIntents, useView } from "@/lib/sim/client/react";
import styles from "./chain-panel.module.css";

export interface ChainPanelProps {
  /** O assento que a tela joga agora (hot-seat provisório até a #123). */
  readonly seat: Seat;
  /** O assento do jogador da tela: "You" nos textos. */
  readonly viewer: Seat;
  readonly onSeatChange: (seat: Seat) => void;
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

export function ChainPanel({ seat, viewer, onSeatChange, defs }: ChainPanelProps) {
  const view = useView(seat);
  const intents = useLegalIntents(seat);
  const dispatch = useDispatch();
  const [error, setError] = useState<string | null>(null);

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
  const intent = intents.find(isMainAction);
  const over = view.status.kind === "finished";
  // Sem intent legal o botão fica desabilitado com o rótulo que o estado pede.
  const kind: MainAction["type"] =
    intent?.type ?? (count > 0 ? "passPriority" : view.showdown ? "passFocus" : "endTurn");
  const opponent: Seat = viewer === "p1" ? "p2" : "p1";
  const who = (player: Seat | null) =>
    player === null ? "None" : player === viewer ? "You" : "Opponent";
  const name = (id: CardInstanceId | null | undefined) => {
    const card = id ? view.cards[id] : undefined;
    return card ? (defs[card.defId]?.name ?? "Unknown card") : "Unknown card";
  };

  return (
    <section className={styles.panel} aria-label="Chain" data-open={open}>
      <div className={styles.header}>
        <h2 className={styles.heading}>
          Chain <span className={styles.count}>{count}</span>
        </h2>
        <button
          type="button"
          className={styles.toggle}
          aria-expanded={open}
          aria-controls={sheetId}
          onClick={() => setOpen(!open)}
        >
          {open ? "Hide chain" : "Show chain"}
        </button>
      </div>
      <p className={styles.state} aria-live="polite" data-testid="chain-state">
        {count > 0 ? "Closed" : "Open"} · {view.showdown ? "Showdown" : "Neutral"}
      </p>
      <p className={styles.state} aria-live="polite" data-testid="chain-priority">
        Priority: {over ? "None" : who(view.chain.priority)}
        {view.showdown && !over && <> · Focus: {who(view.showdown.focus)}</>}
      </p>
      <div id={sheetId} className={styles.sheet}>
        {count > 0 ? (
          <ol aria-label="Chain items" className={styles.items}>
            {[...items].reverse().map((item, index) => {
              const targets = Object.values(item.frame?.targets ?? {}).flat();
              return (
                <li key={item.id} className={styles.item}>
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
                </li>
              );
            })}
          </ol>
        ) : (
          <p className={styles.muted}>Nothing on the chain.</p>
        )}
      </div>
      {/* Provisório até o fluxo hot-seat da #123: qual assento a tela joga. */}
      <label className={styles.seat}>
        Playing as
        <select
          value={seat}
          onChange={(event) => {
            onSeatChange(event.target.value as Seat);
            setError(null);
          }}
        >
          <option value={viewer}>You</option>
          <option value={opponent}>Opponent</option>
        </select>
      </label>
      <button
        type="button"
        className={styles.action}
        data-testid="chain-action"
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
    </section>
  );
}
