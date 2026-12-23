/**
 * Sair ou fechar a sala com o socket caído (#1303): a tela segue na hora, e o
 * `leave` vai quando a rede voltar. Some depois de alguns minutos; a sala parada
 * expira sozinha no servidor.
 */

import { PROTOCOL_VERSION } from "@/lib/sim/online";
import { connectOnline, type OnlineConnection } from "@/lib/sim/online/connection";
import { onlineWsUrl, readOnlineSession } from "./online-session";

const GIVE_UP_MS = 5 * 60_000;

export function sendFarewell(code: string, token: string, authToken: string | undefined): void {
  let connection: OnlineConnection | null = null;
  let done = false;
  const finish = () => {
    done = true;
    window.clearTimeout(timer);
    connection?.dispose();
  };
  const timer = window.setTimeout(finish, GIVE_UP_MS);
  try {
    connection = connectOnline({
      url: onlineWsUrl(),
      hello: () => ({
        type: "hello",
        v: PROTOCOL_VERSION,
        action: "resume",
        roomCode: code,
        token,
        ...(authToken === undefined ? {} : { authToken }),
      }),
      handlers: {
        onStatus() {},
        onMessage(message) {
          if (done || (message.type !== "welcome" && message.type !== "error")) return;
          // Quem voltou para a sala entretanto tem um assento novo: não sai de novo.
          if (message.type === "welcome" && readOnlineSession(code) === null) {
            connection?.send({ type: "leave", v: PROTOCOL_VERSION });
          }
          finish();
        },
      },
    });
  } catch {
    finish();
  }
}
