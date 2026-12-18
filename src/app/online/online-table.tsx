"use client";

import { useEffect, useState } from "react";
import type { Seat } from "@/lib/sim/engine";
import type { RoomView } from "@/lib/sim/online";
import type { ConnectionStatus } from "@/lib/sim/online/connection";
import type { RemoteMatchController } from "@/lib/sim/client";
import { MatchProvider } from "@/lib/sim/client/react";
import {
  useMatchClocks,
  useMatchController,
  useOnlineConnection,
  usePresence,
  useRematch,
} from "@/lib/sim/client/react";
import { PlayerNamesProvider, type SeatPlates } from "@/components/table/player-names";
import { MatchTable } from "@/app/practice/match-table";
import { OnlineRoomPanel } from "./online-lobby";

const otherSeat = (seat: Seat): Seat => (seat === "p1" ? "p2" : "p1");

function formatClock(deadline: number | undefined, now: number): string | undefined {
  if (deadline === undefined) return undefined;
  const remaining = Math.max(0, deadline - now);
  const minutes = Math.floor(remaining / 60_000);
  const seconds = Math.floor((remaining % 60_000) / 1_000);
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export interface OnlineTableProps {
  readonly controller: RemoteMatchController;
  readonly seat: Seat;
  readonly room: RoomView;
  readonly connection: ConnectionStatus;
  readonly onLeaveRoom: () => void;
}

export function OnlineTable({ controller, seat, room, connection, onLeaveRoom }: OnlineTableProps) {
  return (
    <MatchProvider controller={controller}>
      <OnlineMatch seat={seat} room={room} connection={connection} onLeaveRoom={onLeaveRoom} />
    </MatchProvider>
  );
}

function OnlineMatch({
  seat,
  room,
  connection,
  onLeaveRoom,
}: Omit<OnlineTableProps, "controller">) {
  const controller = useMatchController() as RemoteMatchController;
  const clocks = useMatchClocks();
  const presence = usePresence();
  const rematch = useRematch();
  const onlineConnection = useOnlineConnection();
  const opponentSeat = otherSeat(seat);
  const opponentName =
    presence.seats[opponentSeat].name || room.seats[opponentSeat]?.name || "Opponent";
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, []);
  const inviteUrl =
    typeof window === "undefined"
      ? `/online/room/${room.code}`
      : `${window.location.origin}/online/room/${room.code}`;
  const clockFor = (who: Seat) =>
    formatClock(clocks.actionDeadlineAt[who], now) ??
    formatClock(clocks.disconnectDeadlineAt[who], now);
  const plates: SeatPlates = {
    [seat]: { name: "You", ...(clockFor(seat) === undefined ? {} : { clock: clockFor(seat) }) },
    [opponentSeat]: {
      name: opponentName,
      ...(clockFor(opponentSeat) === undefined ? {} : { clock: clockFor(opponentSeat) }),
    },
  };
  const sourceLabel = `Room ${room.code}${room.seed !== undefined ? ` · Seed ${room.seed}` : ""}`;
  return (
    <PlayerNamesProvider plates={plates}>
      <MatchTable
        sourceLabel={sourceLabel}
        sourceKind="deck"
        undoEnabled={false}
        online={{
          title: "Online",
          roomCode: room.code,
          inviteUrl,
          opponentName,
          opponentSeat,
          connection,
          pendingIntent: onlineConnection.pendingIntentId !== null,
          rematch,
          onRematch: () => controller.requestRematch(),
          onLeaveRoom,
          lobbyPanel: (
            <OnlineRoomPanel
              room={room}
              seat={seat}
              opponentName={opponentName}
              inviteUrl={inviteUrl}
              presence={presence}
              rematch={rematch}
              onRematch={() => controller.requestRematch()}
              onLeaveRoom={onLeaveRoom}
            />
          ),
        }}
      />
    </PlayerNamesProvider>
  );
}
