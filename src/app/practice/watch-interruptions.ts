/**
 * Quando o tempo do Auto resolve para (#1296): aba escondida ou um modal aberto
 * (Setup, Trash, preview grande, ajuda, confirmações), e, no Hold, a barra de
 * jogada aberta (o toast de erro usa o mesmo testid e fica de fora). Só eventos:
 * nada de quadros ou intervalos.
 */

const MODAL_SELECTOR = [
  '[role="dialog"]',
  '[role="alertdialog"]',
  '[data-testid="setup-backdrop"]',
  '[data-testid="card-preview-backdrop"]',
].join(", ");

const PLAY_BAR_SELECTOR = '[data-testid="play-action"]:not([data-top-toast])';

export function isInterrupted(): boolean {
  return document.visibilityState === "hidden" || document.querySelector(MODAL_SELECTOR) !== null;
}

/** Chama `onChange` já e a cada mudança; devolve como parar de observar. */
export function watchInterruptions(
  onChange: (interrupted: boolean, responding: boolean) => void,
): () => void {
  let last = "";
  const check = () => {
    const interrupted = isInterrupted();
    const responding = document.querySelector(PLAY_BAR_SELECTOR) !== null;
    const key = `${interrupted} ${responding}`;
    if (key === last) return;
    last = key;
    onChange(interrupted, responding);
  };
  const observer = new MutationObserver(check);
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["role", "data-testid"],
  });
  document.addEventListener("visibilitychange", check);
  check();
  return () => {
    observer.disconnect();
    document.removeEventListener("visibilitychange", check);
  };
}
