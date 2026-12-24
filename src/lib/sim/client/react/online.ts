"use client";

/**
 * Hooks do modo online (F7 I4): conexão, rejeição de intent, relógios, presença
 * e rematch, lidos do `RemoteMatchController` pelo mesmo
 * `useSyncExternalStore` dos hooks da partida. Cada feature mora no seu módulo;
 * este arquivo é a re-exportação estável.
 */

export { useOnlineConnection } from "./online-connection";
export { useIntentRejection } from "./online-rejection";
export { useMatchClocks } from "./online-clocks";
export { usePresence } from "./online-presence";
export { useRematch } from "./online-rematch";
export { useSeries, useSeriesSecondsLeft, useSideboardDraft } from "./online-series";
export type { SeriesControls, SideboardDraftControls } from "./online-series";
export { useLooseSideboard, type LooseSideboard } from "./sideboard";
export { useRankedProfile } from "./online-ranked";
export type { RankedProfileState, UseRankedProfileOptions } from "./online-ranked";
export {
  useRankedResult,
  RANKED_RESULT_TIMEOUT_MS,
  RANKED_RESULT_FALLBACK_ERROR,
} from "./online-ranked-result";
export type { RankedResultState } from "./online-ranked-result";

export { useMatchCosmetics, useMatchAltArt } from "./online-cosmetics";
