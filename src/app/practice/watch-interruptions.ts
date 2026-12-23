/**
 * Quando o tempo do Auto resolve para (#1296): aba escondida ou um modal aberto
 * (Setup, Trash, preview grande, ajuda, confirmações). Só eventos: nada de
 * quadros ou intervalos.
 */

const MODAL_SELECTOR = [
  '[role="dialog"]',
  '[role="alertdialog"]',
  '[data-testid="setup-backdrop"]',
  '[data-testid="card-preview-backdrop"]',
].join(", ");

export function isInterrupted(): boolean {
  return document.visibilityState === "hidden" || document.querySelector(MODAL_SELECTOR) !== null;
}

/** Chama `onChange` já e a cada mudança; devolve como parar de observar. */
export function watchInterruptions(onChange: (interrupted: boolean) => void): () => void {
  let last: boolean | null = null;
  const check = () => {
    const next = isInterrupted();
    if (next === last) return;
    last = next;
    onChange(next);
  };
  const observer = new MutationObserver(check);
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["role"],
  });
  document.addEventListener("visibilitychange", check);
  check();
  return () => {
    observer.disconnect();
    document.removeEventListener("visibilitychange", check);
  };
}
