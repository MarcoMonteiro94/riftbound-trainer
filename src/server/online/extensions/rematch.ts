/**
 * Extensão I7b (stub): votos de rematch e criação da nova partida entram na
 * sub-issue I7b. Por enquanto é no-op (o handler `rematch` responde
 * `not_allowed`).
 */

import type { RoomRuntime } from "../room-runtime";
import type { RoomExtension } from "./types";

export function createRematchExtension(rt: RoomRuntime): RoomExtension {
  void rt;
  return { name: "rematch" };
}
