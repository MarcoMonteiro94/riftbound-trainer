/**
 * Contrato das extensões de sala (F7 I6–I9): pontos estáveis para timers,
 * graça de desconexão, rematch e espectador sem reabrir o núcleo do
 * `RoomManager`. Cada extensão nasce como stub no-op em `extensions/`.
 */

import type {
  ClientMessage,
  MatchClocks,
  MatchSession,
  PresenceView,
  RoomView,
} from "@/lib/sim/online";
import type { Intent, Seat } from "@/lib/sim/engine";
import type { ActiveRoom, RoomConnection, RoomScheduleHandle } from "../room-types";

export interface StateCommittedInfo {
  readonly session: MatchSession;
  readonly seq: number;
  readonly finished: boolean;
  readonly intent: Intent;
}

/** Shared finish clock captured once by the runtime before any extension runs. */
export interface MatchFinishedInfo {
  readonly finishedAt: number;
  readonly season: string;
}

export interface RoomExtension {
  readonly name: string;
  onRoomCreated?(room: ActiveRoom): void;
  onRoomDiscarded?(room: ActiveRoom): void;
  /** Server shutting down: drop timers that belong to no live room (#1477). */
  onServerStopped?(): void;
  onMatchStarted?(room: ActiveRoom, session: MatchSession): void | Promise<void>;
  onMatchFinished?(
    room: ActiveRoom,
    session: MatchSession,
    info: MatchFinishedInfo,
  ): void | Promise<void>;
  onStateCommitted?(room: ActiveRoom, info: StateCommittedInfo): void | Promise<void>;
  /** Best of 3 (#1487): a game ended, or something changed between games. */
  onSeriesChanged?(room: ActiveRoom): void;
  /**
   * Both players left an open best of 3 and its room expired (#1487). `room` is
   * rebuilt from the record, with nobody in it; its matches are about to go.
   */
  onSeriesAbandoned?(room: ActiveRoom): Promise<void>;
  /** Best of 3 (#1487): the series has a winner; its last game already finished. */
  onSeriesFinished?(room: ActiveRoom, info: MatchFinishedInfo): void | Promise<void>;
  /** A room was rehydrated from the store (server restart / resume); extensions resync. */
  onRoomLoaded?(room: ActiveRoom): void | Promise<void>;
  /** Undo/Redo moved the shared history; resync timers and observer projections. */
  onStateSynced?(room: ActiveRoom, session: MatchSession): void | Promise<void>;
  onSeatConnected?(room: ActiveRoom, seat: Seat): void;
  onSeatDisconnected?(room: ActiveRoom, seat: Seat): void;
  onConnectionClosed?(connection: RoomConnection): void;
  onRoomBroadcast?(room: ActiveRoom): void;
  onPresenceBroadcast?(room: ActiveRoom): void;
  onClocksBroadcast?(room: ActiveRoom, clocks: MatchClocks): void;
  onRematchBroadcast?(room: ActiveRoom): void;
  /** Returns true when the extension consumed/rejected the message before dispatch. */
  onBeforeMessage?(connection: RoomConnection, message: ClientMessage): boolean;
  decorateRoomView?(room: ActiveRoom, base: RoomView): RoomView;
  decoratePresence?(room: ActiveRoom, base: PresenceView): PresenceView;
  clocks?(room: ActiveRoom): MatchClocks | undefined;
}

export interface RoomExtensionRuntime {
  readonly actionTimeoutMs: number;
  readonly disconnectGraceMs: number;
  schedule(callback: () => void, ms: number): RoomScheduleHandle;
}
