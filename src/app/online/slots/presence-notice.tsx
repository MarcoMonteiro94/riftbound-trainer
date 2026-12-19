"use client";

/**
 * Slot I6b (stub): aviso de oponente desconectado / reconexão na mesa e no
 * lobby. A implementação entra na sub-issue I6b; por enquanto não renderiza.
 */

import type { Seat } from "@/lib/sim/engine";
import type { RoomView } from "@/lib/sim/online";
import type { ConnectionStatus } from "@/lib/sim/online/connection";

export interface PresenceNoticeProps {
  readonly room: RoomView;
  readonly seat: Seat;
  readonly connection: ConnectionStatus;
}

export function PresenceNotice(props: PresenceNoticeProps): null {
  void props;
  return null;
}
