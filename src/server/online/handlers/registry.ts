/**
 * Registo de handlers por mensagem do protocolo v1 (F7 #864): cada tipo de
 * mensagem e cada ação de `hello` aponta para o seu módulo em `handlers/`.
 * As sub-issues I6–I9 editam só o seu handler/estub, sem tocar no `RoomManager`.
 */

import type { ClientMessage } from "@/lib/sim/online";
import type { RoomConnection } from "../room-types";
import type { RoomRuntime } from "../room-runtime";
import { handleHistory } from "./history";
import { handleIntent } from "./intents";
import { handleLeave } from "./leave";
import { handleCreate, handleDeck, handleJoinOrResume, handlePing, handleReady } from "./lifecycle";
import { handleRematch } from "./rematch";
import { handleQueue } from "./queue";
import { handleSeriesConcede, handleSeriesReady, handleSeriesUnready } from "./series";
import { handleSpectate } from "./spectate";

type HelloMessage = Extract<ClientMessage, { type: "hello" }>;
type HelloAction = HelloMessage["action"];
type NonHelloMessage = Exclude<ClientMessage, { type: "hello" }>;

type MessageHandler<M extends ClientMessage> = (
  rt: RoomRuntime,
  connection: RoomConnection,
  message: M,
) => void | Promise<void>;

type HelloHandler = MessageHandler<HelloMessage>;

export interface RoomHandlers {
  readonly hello: { readonly [A in HelloAction]: HelloHandler };
  readonly messages: {
    readonly [K in NonHelloMessage["type"]]: MessageHandler<Extract<NonHelloMessage, { type: K }>>;
  };
}

export function createRoomHandlers(): RoomHandlers {
  return {
    hello: {
      create: handleCreate,
      join: handleJoinOrResume,
      resume: handleJoinOrResume,
      spectate: handleSpectate,
    },
    messages: {
      deck: handleDeck,
      ready: handleReady,
      intent: handleIntent,
      undo: handleHistory,
      redo: handleHistory,
      ping: handlePing,
      rematch: handleRematch,
      leave: handleLeave,
      queue: handleQueue,
      seriesReady: handleSeriesReady,
      seriesUnready: handleSeriesUnready,
      seriesConcede: handleSeriesConcede,
    },
  };
}

export async function dispatchRoomMessage(
  rt: RoomRuntime,
  connection: RoomConnection,
  message: ClientMessage,
  handlers: RoomHandlers = createRoomHandlers(),
): Promise<void> {
  if (message.type === "hello") {
    await handlers.hello[message.action](rt, connection, message);
    return;
  }
  if (rt.interceptMessage(connection, message)) return;
  const handler = handlers.messages[message.type] as MessageHandler<typeof message>;
  await handler(rt, connection, message);
}
