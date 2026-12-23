"use client";

/**
 * Leitura reativa do controller de espectador (F7 I9c): os mesmos dados que a
 * mesa online recebe, mas sem view de assento — `useSpectatorSnapshot` expõe a
 * projeção de espectador (`projectSpectatorState`) e seus metadados para a
 * página `/online/watch/[code]`.
 */

import { useCallback, useSyncExternalStore } from "react";
import type { CardDefinitionMap, GameState } from "@/lib/sim/engine";
import type {
  AltArtMap,
  MatchClocks,
  MatchCosmetics,
  PresenceView,
  RematchView,
} from "@/lib/sim/online";
import type { LogEntry, MatchController } from "../match-controller";
import type { SeatNames } from "../seat-names";
import type { SpectatorMatchController } from "../online/spectator-controller";
import { useMatchController } from "./match-context";

export interface SpectatorSnapshot {
  readonly view: GameState;
  readonly defs: CardDefinitionMap;
  readonly log: readonly LogEntry[];
  readonly clocks: MatchClocks;
  readonly presence: PresenceView;
  readonly seatNames: SeatNames;
  readonly rematch: RematchView;
  readonly cosmetics: MatchCosmetics;
  readonly altArt: AltArtMap;
  readonly version: number;
}

/** The spectator controller under a match context, or a clear error for a wrong provider. */
export function spectatorControllerOf(controller: MatchController): SpectatorMatchController {
  if (!("spectator" in controller) || controller.spectator !== true) {
    throw new Error("Expected a spectator match controller.");
  }
  return controller as SpectatorMatchController;
}

/** Reactive read of the spectator match: re-renders on every server update. */
export function useSpectatorSnapshot(): SpectatorSnapshot {
  const controller = spectatorControllerOf(useMatchController());
  const subscribe = useCallback(
    (onChange: () => void) => controller.subscribe(onChange),
    [controller],
  );
  const getVersion = useCallback(() => controller.getVersion(), [controller]);
  useSyncExternalStore(subscribe, getVersion, getVersion);
  return {
    view: controller.getSpectatorView(),
    defs: controller.defs,
    log: controller.getLog(),
    clocks: controller.getClocks(),
    presence: controller.getPresence(),
    seatNames: controller.getSeatNames(),
    rematch: controller.getRematch(),
    cosmetics: controller.getCosmetics(),
    altArt: controller.getAltArt(),
    version: controller.getVersion(),
  };
}
