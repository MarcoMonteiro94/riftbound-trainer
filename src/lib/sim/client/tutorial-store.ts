/**
 * Progresso do tutorial guiado (#688) no localStorage: o histórico de intents
 * (como `exportHistory` salva e `resume` lê) para sair e voltar no mesmo
 * passo, e uma marca de concluído. Storage bloqueado não é erro: o tutorial só
 * não lembra onde parou.
 */

import type { IntentInput } from "@/lib/sim/engine";
import type { ResumeHistory } from "./match-controller";

export const TUTORIAL_PROGRESS_KEY = "riftbound.tutorial.progress";
export const TUTORIAL_DONE_KEY = "riftbound.tutorial.done";
export const TUTORIAL_STORE_EVENT = "riftbound-tutorial-change";

const VERSION = 1;

export function parseTutorialProgress(raw: string | null): ResumeHistory | null {
  if (!raw) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const { version, intents, applied } = value as Record<string, unknown>;
  if (version !== VERSION || !Array.isArray(intents)) return null;
  if (typeof applied !== "number" || !Number.isInteger(applied)) return null;
  if (applied < 0 || applied > intents.length) return null;
  if (!intents.every((intent) => typeof intent === "object" && intent !== null)) return null;
  return { intents: intents as IntentInput[], applied };
}

function read(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null): void {
  if (typeof window === "undefined") return;
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // Storage blocked: nada a lembrar.
  }
  try {
    window.dispatchEvent(new Event(TUTORIAL_STORE_EVENT));
  } catch {
    // Sem DOM: só o storage importa.
  }
}

export function readTutorialProgress(): ResumeHistory | null {
  return parseTutorialProgress(read(TUTORIAL_PROGRESS_KEY));
}

/** The raw saved progress, a stable snapshot for `useSyncExternalStore`. */
export function tutorialProgressRaw(): string {
  return read(TUTORIAL_PROGRESS_KEY) ?? "";
}

export function saveTutorialProgress(history: ResumeHistory): void {
  write(
    TUTORIAL_PROGRESS_KEY,
    JSON.stringify({ version: VERSION, intents: history.intents, applied: history.applied }),
  );
}

export function clearTutorialProgress(): void {
  write(TUTORIAL_PROGRESS_KEY, null);
}

export function markTutorialDone(): void {
  write(TUTORIAL_DONE_KEY, "1");
}

export function tutorialDone(): boolean {
  return read(TUTORIAL_DONE_KEY) === "1";
}

export function subscribeTutorialStore(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const onStorage = (event: StorageEvent) => {
    if (event.key === TUTORIAL_PROGRESS_KEY || event.key === TUTORIAL_DONE_KEY) listener();
  };
  window.addEventListener(TUTORIAL_STORE_EVENT, listener);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(TUTORIAL_STORE_EVENT, listener);
    window.removeEventListener("storage", onStorage);
  };
}
