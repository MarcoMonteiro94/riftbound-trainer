"use client";

/**
 * Composição única dos slots das telas online (F7 #864): cada feature de
 * I6–I9 edita apenas o seu componente em `slots/`; as telas
 * (`online-lobby.tsx`, `online-room-panel.tsx`, `online-table.tsx`,
 * `match-lifecycle.tsx`) só consomem props de slot estáveis.
 */

import type { Seat } from "@/lib/sim/engine";
import type { RoomView } from "@/lib/sim/online";
import type { ConnectionStatus } from "@/lib/sim/online/connection";
import type { OnlineTableSlots } from "../../practice/match-table";
import type { OnlineLobbySlots } from "../online-lobby";
import type { OnlineRoomPanelSlots } from "../online-room-panel";
import { LifecycleResultNotice, LifecycleWaitingNotice } from "./lifecycle-notice";
import { PresenceNotice } from "./presence-notice";
import { OnlineDecisionDialog } from "./decision-modal";
import { PriorityNotice } from "./priority-notice";
import { OnlineRankedResult } from "./ranked-result";
import { ResponseReopenSlot } from "./response-modal";
import { WatchLink } from "./watch-link";

export interface OnlineSlotContext {
  readonly room: RoomView;
  readonly seat: Seat;
  readonly connection: ConnectionStatus;
  /** Contas beta (#1209): sem acesso, o resultado Ranked não é renderizado. */
  readonly showRankedResult?: boolean;
}

export function lobbySlotsFor({ room, seat, connection }: OnlineSlotContext): OnlineLobbySlots {
  return {
    footer: <WatchLink room={room} variant="lobby" />,
    notices: <PresenceNotice room={room} seat={seat} connection={connection} />,
  };
}

export function roomPanelSlotsFor({
  room,
  seat,
  connection,
}: OnlineSlotContext): OnlineRoomPanelSlots {
  return {
    actions: <WatchLink room={room} variant="panel" />,
    notices: <PresenceNotice room={room} seat={seat} connection={connection} />,
  };
}

export function onlineTableSlotsFor({
  room,
  seat,
  connection,
  showRankedResult = true,
}: OnlineSlotContext): OnlineTableSlots {
  return {
    banners: <PresenceNotice room={room} seat={seat} connection={connection} />,
    reopen: <ResponseReopenSlot connection={connection} />,
    lifecycle: {
      result: <LifecycleResultNotice />,
      waiting: <LifecycleWaitingNotice />,
      ...(room.mode === "ranked" && showRankedResult
        ? { rankedResult: <OnlineRankedResult /> }
        : {}),
    },
    panel: <PriorityNotice room={room} seat={seat} />,
    decision: <OnlineDecisionDialog seat={seat} connection={connection} />,
  };
}
