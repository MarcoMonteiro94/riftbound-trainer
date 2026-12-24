/**
 * Tipos públicos do controller remoto online e contrato das extensões por
 * feature (F7 I4–I9). `online-controller.ts` re-exporta estes tipos.
 */

import type { SideboardChanges } from "@/lib/sim/cards";
import type { Intent, Seat } from "@/lib/sim/engine";
import type {
  AltArtMap,
  ClientMessage,
  MatchClocks,
  MatchCosmetics,
  MatchSnapshot,
  PresenceView,
  RankedResultView,
  RematchView,
  ServerMessage,
} from "@/lib/sim/online";
import type { ConnectionStatus, OnlineConnection } from "@/lib/sim/online/connection";
import type { MatchController } from "../match-controller";
import type { AutoResolveMemory } from "./auto-resolve-memory";
import type { ClientSeries } from "./series-state";

export interface RemoteMatchControllerOptions {
  readonly connection: OnlineConnection;
  readonly roomCode: string;
  readonly seat: Seat;
  readonly initial: MatchSnapshot;
  readonly onSnapshot?: (snapshot: MatchSnapshot) => void;
  /** #1439: o que o Auto resolve lembra quando o controller é recriado na reconexão. */
  readonly autoResolveMemory?: AutoResolveMemory;
}

export interface RemoteMatchController extends MatchController {
  readonly online: true;
  /** Advances with a server message (state/welcome/matchStart/presence/rematch/rejected). */
  applyServerMessage(message: ServerMessage): void;
  /** O socket caiu: o Auto resolve só volta a contar depois de um estado do servidor. */
  connectionLost(): void;
  getConnection(): { readonly status: ConnectionStatus; readonly pendingIntentId: string | null };
  getLastRejection(): {
    readonly nonce: number;
    readonly code: string;
    readonly message: string;
  } | null;
  getLastLocalIntent(): {
    readonly intentId: string;
    readonly intent: Intent;
    readonly sentAt: number;
  } | null;
  getClocks(): MatchClocks;
  getPresence(): PresenceView;
  getRematch(): RematchView;
  getCosmetics(): MatchCosmetics;
  getAltArt(): AltArtMap;
  /** Own Ranked rating change once the server sends it (#1177). */
  getRankedResult(): RankedResultView | null;
  /** Player-safe error when the Ranked rating update failed (#1177). */
  getRankedResultError(): string | null;
  requestRematch(): void;
  /** Melhor de 3 (#1488): null até o servidor mandar a série. */
  getSeries(): ClientSeries | null;
  /** Pronto para o próximo jogo, com as trocas. False quando nada foi enviado. */
  sendSeriesReady(changes: SideboardChanges): boolean;
  /** Volta atrás no pronto; a lista enviada fica. False quando nada foi enviado. */
  sendSeriesUnready(): boolean;
  concedeSeries(): boolean;
}

export interface PendingRemoteIntent {
  readonly intentId: string;
  readonly intent: Intent;
  readonly expectedSeq: number;
  readonly sentAt: number;
}

export interface LocalRemoteIntent {
  readonly intentId: string;
  readonly intent: Intent;
  readonly sentAt: number;
}

/** Stateful helpers handed to a per-feature controller extension. */
export interface RemoteControllerExtensionApi {
  readonly seat: Seat;
  readonly connection: OnlineConnection;
  getSnapshot(): MatchSnapshot;
  patchSnapshot(patch: Partial<MatchSnapshot>): void;
  notify(): void;
  getPendingIntent(): PendingRemoteIntent | null;
  setPendingIntent(pending: PendingRemoteIntent | null): void;
  getLastLocalIntent(): LocalRemoteIntent | null;
  setLastLocalIntent(intent: LocalRemoteIntent | null): void;
  sendClientMessage(message: ClientMessage): boolean;
}

export interface RejectedHandlingContext {
  readonly message: Extract<ServerMessage, { type: "rejected" }>;
  readonly stale: boolean;
}

/**
 * Per-feature extension of the remote controller. `handleServerMessage` runs
 * for the messages the core does not consume (e.g. `rematch`, `queue`) and
 * returns true when it handled it; `handleRejected` runs before the core
 * records a rejection and returns true when it consumed/suppressed it.
 */
export interface RemoteControllerExtension {
  readonly name: string;
  handleServerMessage?(message: ServerMessage, api: RemoteControllerExtensionApi): boolean;
  handleRejected?(context: RejectedHandlingContext, api: RemoteControllerExtensionApi): boolean;
}
