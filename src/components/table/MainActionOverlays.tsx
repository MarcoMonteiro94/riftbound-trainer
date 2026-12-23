"use client";

/**
 * #1295: the new main-button positions that live in a layer over the board:
 * Beside the hand (desktop and phones), Click the table's pill is rendered
 * inside the battlefields host, and the phone Center card. They render the
 * same `ChainAction`, so there is never a second `chain-action` on screen.
 * The card/pill falls back to a free action-row button when a crowded board
 * would otherwise be covered.
 */

import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { CardDefinitionMap, Seat } from "@/lib/sim/engine";
import type { TableView } from "@/lib/sim/client";
import { usePendingDecision, useView } from "@/lib/sim/client/react";
import { findCatalogCard } from "@/lib/sim/cards";
import { CardImage } from "@/components/cards";
import { ChainAction, useMainAction } from "./ChainPanel";
import { useOpponentName } from "./opponent-name";
import { useMainButtonDesktop, useMainButtonPosition } from "./use-main-button-position";
import positionStyles from "./main-action-positions.module.css";

interface ActionContext {
  readonly title: string;
  readonly detail: string;
  readonly imageUrl: string | null;
}

function useActionContext(seat: Seat, defs: CardDefinitionMap, table: TableView): ActionContext {
  const view = useView(seat);
  const decision = usePendingDecision(seat);
  const opponentName = useOpponentName();
  const action = useMainAction(seat);
  const items = view.chain.items;
  const top = items[items.length - 1];
  const nameOf = (id: string | null | undefined): string | null => {
    if (!id) return null;
    const card = view.cards[id as keyof typeof view.cards];
    return card ? (defs[card.defId]?.name ?? "Unknown card") : null;
  };
  if (top !== undefined) {
    const title =
      top.kind === "card"
        ? (nameOf(top.sourceId) ?? "Unknown card")
        : (nameOf(top.sourceId) ?? "Ability");
    const owner = top.controller === seat ? "You" : opponentName;
    return {
      title,
      detail: owner,
      imageUrl: top.sourceId ? (findCatalogCard(title)?.imageUrl ?? null) : null,
    };
  }
  if (view.showdown !== null) {
    const battlefield = view.battlefields.find((bf) => bf.card === view.showdown?.battlefield);
    const place = battlefield ? (nameOf(battlefield.card) ?? "Battlefield") : "Battlefield";
    return { title: "Showdown", detail: place, imageUrl: null };
  }
  if (decision !== null && decision.seat === seat) {
    return { title: "Your choice", detail: "", imageUrl: null };
  }
  if (view.status.kind === "finished") return { title: "Game over", detail: "", imageUrl: null };
  const waiting =
    action.intent === undefined && view.chain.priority !== seat && view.turn.turnPlayer !== seat;
  if (waiting) return { title: opponentName, detail: "has Priority", imageUrl: null };
  const ready = table.you.runes.filter((rune) => !rune.exhausted).length;
  return {
    title: "Your turn",
    detail: `${ready} ${ready === 1 ? "rune" : "runes"} ready`,
    imageUrl: null,
  };
}

function HandActionLayer({
  seat,
  defs,
  table,
}: {
  readonly seat: Seat;
  readonly defs: CardDefinitionMap;
  readonly table: TableView;
}) {
  const desktop = useMainButtonDesktop();
  const view = useView(seat);
  const context = useActionContext(seat, defs, table);
  if (view.status.kind === "finished") return null;
  return (
    <div
      className={positionStyles.handLayer}
      data-testid="hand-action-layer"
      data-desktop={desktop ? "true" : undefined}
    >
      {desktop ? (
        <p className={positionStyles.handContext} data-testid="hand-action-context">
          <strong title={context.title}>{context.title}</strong>
          {context.detail === "" ? null : <span>{context.detail}</span>}
        </p>
      ) : null}
      <ChainAction seat={seat} place="hand" />
    </div>
  );
}

interface CenterBox {
  readonly left: number;
  readonly top: number;
  readonly crowded: boolean;
}

function CenterMobileLayer({
  seat,
  defs,
  table,
}: {
  readonly seat: Seat;
  readonly defs: CardDefinitionMap;
  readonly table: TableView;
}) {
  const view = useView(seat);
  const context = useActionContext(seat, defs, table);
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<CenterBox | null>(null);
  const chain = view.chain.items.length > 0;
  const measure = useCallback(() => {
    const element = ref.current;
    const board = element?.closest<HTMLElement>('[data-testid="table"]');
    if (!element || !board) return;
    const boardRect = board.getBoundingClientRect();
    const battlefields = board.querySelector<HTMLElement>('[data-area="battlefields"]');
    if (!battlefields) return;
    const bfRect = battlefields.getBoundingClientRect();
    if (bfRect.width < 1 || bfRect.height < 1) return;
    const height = chain ? 166 : 102;
    const cardLeft = bfRect.left + (bfRect.width - 118) / 2;
    const cardTop = bfRect.bottom - (chain ? 22 : 26) - height;
    const landscape =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(max-height: 500px)").matches;
    let crowded = landscape;
    if (!landscape) {
      const targets = board.querySelectorAll<HTMLElement>(
        '[data-area="battlefield"] [data-card-id], [data-area="you"] [data-area="hand"] [data-card-id], [data-area="you"] [data-rune-card]',
      );
      for (const target of targets) {
        if (target.getClientRects().length === 0) continue;
        const rect = target.getBoundingClientRect();
        if (rect.width < 1 || rect.height < 1) continue;
        const overlapX = Math.min(cardLeft + 118, rect.right) - Math.max(cardLeft, rect.left);
        const overlapY = Math.min(cardTop + height, rect.bottom) - Math.max(cardTop, rect.top);
        if (overlapX > 1 && overlapY > 1) {
          crowded = true;
          break;
        }
      }
    }
    let left = cardLeft - boardRect.left;
    let top = cardTop - boardRect.top;
    if (crowded) {
      const matchTable = board.closest<HTMLElement>('[data-testid="match-table"]');
      const slot = landscape
        ? matchTable?.querySelector<HTMLElement>('[data-area="turn-actions"]')
        : matchTable?.querySelector<HTMLElement>("[data-chain-slot]");
      const slotRect = slot?.getBoundingClientRect();
      left = landscape
        ? slotRect !== undefined && slotRect.width >= 1
          ? slotRect.left - boardRect.left - (98 - slotRect.width) / 2
          : boardRect.width - 98 - 50
        : (boardRect.width - 98) / 2;
      top =
        slotRect !== undefined && slotRect.height >= 1
          ? slotRect.top - boardRect.top + Math.max(0, (slotRect.height - 44) / 2)
          : bfRect.bottom - boardRect.top - 60;
    }
    setBox((previous) =>
      previous !== null &&
      Math.abs(previous.left - left) < 0.5 &&
      Math.abs(previous.top - top) < 0.5 &&
      previous.crowded === crowded
        ? previous
        : { left, top, crowded },
    );
  }, [chain]);

  useLayoutEffect(() => {
    measure();
    const frame = requestAnimationFrame(measure);
    const board = ref.current?.closest<HTMLElement>('[data-testid="table"]');
    const battlefields = board?.querySelector<HTMLElement>('[data-area="battlefields"]');
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    if (board) observer?.observe(board);
    if (battlefields) observer?.observe(battlefields);
    window.addEventListener("resize", measure);
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [measure, view.seq]);

  if (view.status.kind === "finished") return null;
  return (
    <div
      ref={ref}
      className={positionStyles.centerMobile}
      data-testid="center-mobile-layer"
      data-chain={chain ? "true" : "false"}
      data-crowded={box?.crowded === true ? "true" : undefined}
      style={
        box === null ? { visibility: "hidden" } : { left: `${box.left}px`, top: `${box.top}px` }
      }
    >
      {box?.crowded !== true && chain ? (
        <span className={positionStyles.centerArt}>
          <CardImage src={context.imageUrl} sizes="62px" fallback={<span>{context.title}</span>} />
        </span>
      ) : null}
      {box?.crowded !== true ? (
        <p className={positionStyles.centerContext} data-testid="center-mobile-context">
          <strong title={context.title}>{context.title}</strong>
          {context.detail === "" ? null : <span>{context.detail}</span>}
        </p>
      ) : null}
      <ChainAction seat={seat} place="center-mobile" />
    </div>
  );
}

export function MainActionOverlay({
  seat,
  defs,
  table,
}: {
  readonly seat: Seat;
  readonly defs: CardDefinitionMap;
  readonly table: TableView;
}) {
  const position = useMainButtonPosition();
  if (position === "hand") return <HandActionLayer seat={seat} defs={defs} table={table} />;
  if (position === "center") return <CenterMobileLayer seat={seat} defs={defs} table={table} />;
  return null;
}
