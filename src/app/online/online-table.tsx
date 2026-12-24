"use client";

/**
 * Mesa online (F7 I4): `MatchProvider` com o controller remoto e
 * `MatchTable` em modo online. Relógios/placas, slot do painel e slots de
 * ciclo de vida vêm dos módulos em `slots/` para I6–I9 plugarem features
 * sem editar esta composição.
 */

import { useEffect } from "react";
import type { Seat } from "@/lib/sim/engine";
import type { FeedbackDeckSummary } from "@/lib/feedback";
import type { RoomView } from "@/lib/sim/online";
import type { ConnectionStatus } from "@/lib/sim/online/connection";
import type { RemoteMatchController } from "@/lib/sim/client";
import { MatchProvider } from "@/lib/sim/client/react";
import {
  useMatchAltArt,
  useMatchClocks,
  useMatchController,
  useMatchCosmetics,
  useOnlineConnection,
  usePresence,
  useRematch,
} from "@/lib/sim/client/react";
import { PlayerNamesProvider } from "@/components/table/player-names";
import { useAutoResolve } from "@/app/practice/auto-resolve-control";
import { AutoResolver } from "@/app/practice/auto-resolver";
import { MatchTable } from "@/app/practice/match-table";
import { OnlineRoomPanel } from "./online-room-panel";
import { useOnlineSeries } from "./series/use-online-series";
import { useOnlineSeatPlates } from "./slots/online-plates";
import { OnlineResponseProvider } from "./slots/response-modal";
import { onlineTableSlotsFor, roomPanelSlotsFor } from "./slots/online-room-slots";
import { matchDetailPath, matchReplayPath } from "@/app/you/you-data";

const otherSeat = (seat: Seat): Seat => (seat === "p1" ? "p2" : "p1");

export interface OnlineTableProps {
  readonly controller: RemoteMatchController;
  readonly seat: Seat;
  readonly room: RoomView;
  readonly connection: ConnectionStatus;
  readonly error?: string | null;
  /** Contas beta (#1209): sem acesso, esconde o histórico e o resultado Ranked. */
  readonly betaAccess?: boolean;
  readonly onLeaveRoom: () => void;
}

export function OnlineTable({
  controller,
  seat,
  room,
  connection,
  error = null,
  betaAccess = true,
  onLeaveRoom,
}: OnlineTableProps) {
  return (
    <MatchProvider controller={controller}>
      <OnlineAutoResolve controller={controller} />
      <OnlineMatch
        seat={seat}
        room={room}
        connection={connection}
        error={error}
        betaAccess={betaAccess}
        onLeaveRoom={onLeaveRoom}
      />
    </MatchProvider>
  );
}

/** #1439: o mesmo Auto resolve do Practice, com a escolha salva no aparelho. */
function OnlineAutoResolve({ controller }: { readonly controller: RemoteMatchController }) {
  const [mode] = useAutoResolve();
  useEffect(() => {
    controller.setAutoResolveMode(mode);
  }, [controller, mode]);
  return <AutoResolver controller={controller} />;
}

function OnlineMatch({
  seat,
  room,
  connection,
  error,
  betaAccess = true,
  onLeaveRoom,
}: Omit<OnlineTableProps, "controller">) {
  const controller = useMatchController() as RemoteMatchController;
  const clocks = useMatchClocks();
  const presence = usePresence();
  const rematch = useRematch();
  const onlineConnection = useOnlineConnection();
  const cosmetics = useMatchCosmetics();
  const altArt = useMatchAltArt();
  const opponentSeat = otherSeat(seat);
  const opponentName =
    presence.seats[opponentSeat].name || room.seats[opponentSeat]?.name || "Opponent";
  const series = useOnlineSeries({
    seat,
    room,
    connection,
    opponentName,
    history: betaAccess && !room.practice && room.historyAvailable !== false,
    roomError: error ?? null,
  });
  const plates = useOnlineSeatPlates({
    seat,
    opponentSeat,
    opponentName,
    clocks,
    ...(series.chrome === undefined ? {} : { wins: series.chrome.score }),
  });
  const inviteUrl =
    typeof window === "undefined"
      ? `/online/room/${room.code}`
      : `${window.location.origin}/online/room/${room.code}`;
  const sourceLabel = `Room ${room.code}${room.seed !== undefined ? ` · Seed ${room.seed}` : ""}`;
  const slotContext = { room, seat, connection, showRankedResult: betaAccess };
  const deckFor = (side: Seat): FeedbackDeckSummary | undefined => {
    const deck = room.seats[side]?.deck;
    return deck === undefined
      ? undefined
      : { name: deck.name, legend: deck.legend, champion: deck.champion };
  };
  const youDeck = deckFor(seat);
  const theirDeck = deckFor(opponentSeat);
  const decks: Partial<Record<Seat, FeedbackDeckSummary>> = {
    ...(youDeck === undefined ? {} : { [seat]: youDeck }),
    ...(theirDeck === undefined ? {} : { [opponentSeat]: theirDeck }),
  };
  const pendingIntent = onlineConnection.pendingIntentId !== null;
  let historyHref: string | undefined;
  let replayHref: string | undefined;
  if (betaAccess && !room.practice && room.matchId !== null && room.historyAvailable !== false) {
    historyHref = matchDetailPath(room.matchId);
    replayHref = matchReplayPath(room.matchId);
  }
  if (series.sideboard !== null) {
    return (
      <>
        {series.sideboard}
        {series.confirm}
      </>
    );
  }
  return (
    <PlayerNamesProvider plates={plates}>
      <OnlineResponseProvider
        seat={seat}
        opponentName={opponentName}
        connection={connection}
        clocks={clocks}
        pendingIntent={pendingIntent}
      >
        <MatchTable
          sourceLabel={sourceLabel}
          sourceKind="deck"
          undoEnabled={room.practice === true}
          tableCosmetics={cosmetics}
          tableCardArts={altArt}
          online={{
            title: "Online",
            roomCode: room.code,
            ...(room.seed === undefined ? {} : { seed: room.seed }),
            matchId: room.matchId,
            mode: room.practice
              ? "Online practice room"
              : room.mode === "ranked"
                ? "Online Ranked"
                : "Online Casual",
            decks,
            inviteUrl,
            opponentName,
            opponentSeat,
            connection,
            error,
            pendingIntent,
            rematch,
            onRematch: () => controller.requestRematch(),
            onLeaveRoom,
            ...(historyHref === undefined ? {} : { historyHref }),
            ...(replayHref === undefined ? {} : { replayHref }),
            lobbyPanel: (
              <OnlineRoomPanel
                room={room}
                seat={seat}
                opponentName={opponentName}
                inviteUrl={inviteUrl}
                presence={presence}
                rematch={rematch}
                slots={roomPanelSlotsFor(slotContext)}
                onRematch={() => controller.requestRematch()}
                onLeaveRoom={onLeaveRoom}
              />
            ),
            slots: onlineTableSlotsFor(slotContext),
            ...(series.chrome === undefined ? {} : { series: series.chrome }),
          }}
        />
        {series.confirm}
      </OnlineResponseProvider>
    </PlayerNamesProvider>
  );
}
