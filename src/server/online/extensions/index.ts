/**
 * Composição única das extensões de sala: o `RoomManager` monta esta lista
 * uma vez; cada sub-issue de I6–I9 edita apenas o seu módulo em
 * `extensions/` (stub no-op até a sub-issue correspondente).
 */

import { createActionTimersExtension } from "./action-timers";
import { createDisconnectGraceExtension } from "./disconnect-grace";
import { createPersonaExtension } from "./persona";
import { createQueueExtension } from "./queue";
import { createRankedExtension } from "./ranked";
import { createRematchExtension } from "./rematch";
import { createSeriesExtension } from "./series";
import { createSpectatorExtension } from "./spectator";
import { createStatsExtension } from "./stats";
import type { RoomExtension } from "./types";
import type { RoomRuntime } from "../room-runtime";

export function createRoomExtensions(rt: RoomRuntime): readonly RoomExtension[] {
  return [
    createSeriesExtension(rt),
    createActionTimersExtension(rt),
    createDisconnectGraceExtension(rt),
    createPersonaExtension(rt),
    createQueueExtension(rt),
    createRankedExtension(rt),
    createStatsExtension(rt),
    createRematchExtension(rt),
    createSpectatorExtension(rt),
  ];
}
