"use client";

/**
 * Slot I6c / #988: bloco "Focus" do painel desktop para dois humanos. Tudo vem
 * da view projetada e dos intents legais do próprio assento (`useView(seat)` /
 * `useLegalIntents(seat)`): nunca lê a view do oponente.
 */

import type { Seat } from "@/lib/sim/engine";
import { useLegalIntents, useMatchController, useView } from "@/lib/sim/client/react";
import { deriveSpotlight, showdownBattlefieldName } from "@/lib/sim/client/online/focus-cues";
import type { RoomView } from "@/lib/sim/online";
import { useOpponentName } from "@/components/table/opponent-name";
import { FocusHero } from "@/components/focus/Spotlight";
import { usePhoneLayout } from "@/components/focus/use-phone-layout";
import { CueSettingsButton } from "@/components/audio/CueSettings";
import panelStyles from "../../practice/match-table.module.css";

export interface PriorityNoticeProps {
  readonly room: RoomView;
  readonly seat: Seat;
}

export function PriorityNotice({ room, seat }: PriorityNoticeProps) {
  const view = useView(seat);
  const legalIntents = useLegalIntents(seat);
  const opponentName = useOpponentName();
  const { defs } = useMatchController();
  const phone = usePhoneLayout();
  const state = deriveSpotlight({
    seat,
    view,
    legalIntents,
    opponentName,
    battlefieldName: showdownBattlefieldName(view, defs),
  });
  if (state === null) return null;
  return (
    <FocusHero
      state={state}
      className={panelStyles.panelSection}
      testId="online-priority-notice"
      roomCode={room.code}
      titleTestId="online-priority-title"
      detailTestId="online-priority-detail"
      hintTestId="online-priority-hint"
      action={phone ? null : <CueSettingsButton />}
    />
  );
}
