/**
 * Fachada das salas online por código (F7 I2/I3, seções 5.2/6/8 de
 * docs/online-architecture.md).
 *
 * O estado e as operações compartilhadas vivem em `RoomRuntime`; os handlers
 * por mensagem em `handlers/` (registo em `handlers/registry.ts`); a partida
 * em `room-match.ts`; e os pontos de extensão de I6–I9 em `extensions/`.
 * `RoomManager` mantém a fila por sala (cedendo ao event loop entre tarefas),
 * o sweep de salas expiradas e o tratamento de erro de fronteira, sem mudar o
 * contrato público.
 */

import {
  DEFAULT_SWEEP_INTERVAL_MS,
  MAX_NAME_LENGTH,
  type ClientMessage,
  isSeriesRequest,
} from "@/lib/sim/online";
import { dispatchRoomMessage, createRoomHandlers, type RoomHandlers } from "./handlers/registry";
import { handleDisconnect } from "./handlers/presence";
import { RoomRuntime } from "./room-runtime";
import type { RoomConnection, RoomManagerOptions } from "./room-types";

export { hashToken, reconstructDefs } from "./room-support";
export type { RoomConnection, RoomManagerOptions } from "./room-types";

export class RoomManager {
  readonly runtime: RoomRuntime;
  private readonly handlers: RoomHandlers;
  private readonly sweepIntervalMs: number;

  constructor(options: RoomManagerOptions = {}) {
    this.runtime = new RoomRuntime(options);
    this.handlers = createRoomHandlers();
    this.sweepIntervalMs = options.sweepIntervalMs ?? DEFAULT_SWEEP_INTERVAL_MS;
    if (this.runtime.store.sweep !== undefined && this.sweepIntervalMs > 0) {
      const timer = setInterval(() => {
        void this.sweepExpired();
      }, this.sweepIntervalMs);
      timer.unref?.();
    }
  }

  /** Deletes expired rooms/matches from the store and drops them from memory. */
  async sweepExpired(): Promise<void> {
    await this.runtime.sweepExpired();
  }

  private queueKeyFor(connection: RoomConnection, message: ClientMessage): string | null {
    if (message.type === "hello" && message.action !== "create" && message.roomCode !== undefined) {
      return message.roomCode;
    }
    return this.runtime.bindingOf(connection)?.room.record.code ?? null;
  }

  /** Serializes operations per room so validate+apply is atomic per room. */
  private rejectUnauthorized(connection: RoomConnection, messageText: string): void {
    this.runtime.sendError(connection, "unauthorized", messageText);
    try {
      connection.close(4003, "Sign in required");
    } catch {
      // Socket already gone.
    }
  }

  /**
   * Toda a área online exige sessão (#1042): `hello`/`queue` devem trazer um
   * `authToken` verificável (Supabase; HMAC só no E2E) ou a conexão já estar
   * autenticada internamente; sem token válido a conexão é fechada com 4003.
   * `ping` continua aberto para o heartbeat.
   */
  private async authenticate(connection: RoomConnection, message: ClientMessage): Promise<boolean> {
    if (message.type === "ping") return true;
    if (message.type === "hello" || message.type === "queue") {
      if (message.authToken !== undefined) {
        const verifier = this.runtime.verifyAccessToken;
        if (verifier === undefined) {
          this.rejectUnauthorized(connection, "Account sign-in is not configured on this server");
          return false;
        }
        const account = await verifier(message.authToken);
        if (account === null) {
          this.rejectUnauthorized(connection, "Invalid account token");
          return false;
        }
        connection.accountId = account.id;
        const displayName = account.displayName?.trim().slice(0, MAX_NAME_LENGTH);
        if (displayName !== undefined && displayName !== "") connection.displayName = displayName;
        else delete connection.displayName;
        connection.accountBeta = account.beta;
        return true;
      }
      if (connection.accountId !== undefined) return true;
      this.rejectUnauthorized(connection, "Sign in to play online");
      return false;
    }
    if (connection.accountId === undefined) {
      this.rejectUnauthorized(connection, "Sign in to play online");
      return false;
    }
    return true;
  }

  handleMessage(connection: RoomConnection, message: ClientMessage): Promise<void> {
    const task = async () => {
      try {
        if (!(await this.authenticate(connection, message))) return;
        await dispatchRoomMessage(this.runtime, connection, message, this.handlers);
      } catch (error) {
        this.runtime.onError(error);
        const text = "Something went wrong on the server";
        if (isSeriesRequest(message.type)) {
          this.runtime.sendSeriesError(connection, "internal_error", text);
        } else this.runtime.sendError(connection, "internal_error", text);
      }
    };
    const key = this.queueKeyFor(connection, message);
    return key === null ? this.runtime.enqueue(task) : this.runtime.enqueueRoom(key, task);
  }

  handleDisconnect(connection: RoomConnection): Promise<void> {
    const key = this.runtime.bindingOf(connection)?.room.record.code ?? null;
    const task = async () => {
      try {
        await handleDisconnect(this.runtime, connection);
      } catch (error) {
        this.runtime.onError(error);
      }
    };
    return key === null ? this.runtime.enqueue(task) : this.runtime.enqueueRoom(key, task);
  }

  /** Resolves after all queued work (tests and graceful shutdown). */
  async drain(): Promise<void> {
    await this.runtime.drain();
  }
}
