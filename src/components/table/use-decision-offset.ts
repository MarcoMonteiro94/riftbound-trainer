"use client";

import { useLayoutEffect, type RefObject } from "react";
import { decisionOffset, type Box } from "./decision-offset";

/** Alvos na mesa: cartas e objetos do pick e os destinos "Play here"/"Move here". */
const TARGETS = '[data-pick], button[aria-label^="Play here"], button[aria-label^="Move here"]';
const PREFER_CLEAR = '[data-testid="main-action-band"], [data-testid="chain-action"]';
const KEEP_CLEAR = '[data-testid="target-toast"]';
const EDGE = 4;

function onBoard(main: HTMLElement, layer: HTMLElement, selector: string): HTMLElement[] {
  return [...main.querySelectorAll<HTMLElement>(selector)].filter(
    (element) => !layer.contains(element) && element.closest('[data-area="panel"]') === null,
  );
}

function boxes(elements: readonly HTMLElement[]): Box[] {
  return elements
    .map((element) => element.getBoundingClientRect())
    .filter((rect) => rect.width > 0 && rect.height > 0);
}

/** Quais são os alvos, não onde estão: escolher um (ou o hover da mão) não os muda. */
function signature(main: HTMLElement, layer: HTMLElement): string {
  return onBoard(main, layer, TARGETS)
    .map(
      (element) =>
        element.dataset.pickId ??
        element.closest<HTMLElement>("[data-card-id]")?.dataset.cardId ??
        element.getAttribute("aria-label") ??
        "",
    )
    .sort()
    .join("|");
}

function place(dialog: HTMLElement, layer: HTMLElement, main: HTMLElement): void {
  const area = layer.getBoundingClientRect();
  // `offsetLeft/Top` ignoram transform e translate: é sempre a posição central.
  const left = area.left + dialog.offsetLeft;
  const top = area.top + dialog.offsetTop;
  const { x, y } = decisionOffset({
    panel: { left, top, right: left + dialog.offsetWidth, bottom: top + dialog.offsetHeight },
    bounds: {
      left: area.left + EDGE,
      top: area.top + EDGE,
      right: area.right - EDGE,
      bottom: area.bottom - EDGE,
    },
    targets: boxes(onBoard(main, layer, TARGETS)),
    keepClear: boxes(onBoard(main, layer, KEEP_CLEAR)),
    preferClear: boxes(onBoard(main, layer, PREFER_CLEAR)),
  });
  dialog.style.translate = x === 0 && y === 0 ? "" : `${x}px ${y}px`;
}

/**
 * #1451: no desktop, tira o painel Decision de cima dos alvos da mesa. A posição é decidida
 * ao abrir (`decisionId`) e só muda se a janela ou os alvos mudarem.
 */
export function useDecisionOffset(
  dialogRef: RefObject<HTMLElement | null>,
  enabled: boolean,
  decisionId: string | undefined,
): void {
  useLayoutEffect(() => {
    if (!enabled) return;
    const dialog = dialogRef.current;
    const layer = dialog?.parentElement;
    const main = document.querySelector<HTMLElement>('[data-testid="match-table"]');
    if (!dialog || !layer || main === null) return;
    let targets = signature(main, layer);
    let frame = 0;
    let live = true;
    const update = () => place(dialog, layer, main);
    // O leque de unidades e a mão só se ajustam depois do primeiro layout.
    const settle = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(update);
      });
    };
    update();
    settle();
    // Uma carta ainda voando para o lugar: mede de novo quando ela pousar.
    const running = (main.getAnimations?.({ subtree: true }) ?? []).filter(
      (animation) => animation.effect?.getTiming().iterations !== Number.POSITIVE_INFINITY,
    );
    if (running.length > 0) {
      void Promise.allSettled(running.map((animation) => animation.finished)).then(() => {
        if (live) update();
      });
    }
    const observer = new MutationObserver(() => {
      const next = signature(main, layer);
      if (next === targets) return;
      targets = next;
      settle();
    });
    observer.observe(main, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["data-pick"],
    });
    window.addEventListener("resize", settle);
    return () => {
      live = false;
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", settle);
      dialog.style.translate = "";
    };
  }, [dialogRef, enabled, decisionId]);
}
