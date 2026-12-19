"use client";

/**
 * Slot I6c (stub): estado de prioridade/chain/showdown para dois humanos no
 * painel da mesa (quem tem a prioridade/foco, espera pelo oponente). A
 * implementação entra na sub-issue I6c; por enquanto não renderiza.
 */

import type { Seat } from "@/lib/sim/engine";
import type { RoomView } from "@/lib/sim/online";

export interface PriorityNoticeProps {
  readonly room: RoomView;
  readonly seat: Seat;
}

export function PriorityNotice(props: PriorityNoticeProps): null {
  void props;
  return null;
}
