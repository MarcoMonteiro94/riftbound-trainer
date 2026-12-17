"use client";

import { useContext } from "react";
import type { CardView, PlayerView } from "@/lib/sim/client";
import { CardList } from "./Card";
import { PlayContext } from "./play-interaction";
import { Zone } from "./Zone";
import styles from "./table.module.css";

/**
 * Cards the viewer may play from the Trash or the Banishment (420.1.a: Flow, or
 * a permission such as Undying Legion's). Only the ones with a legal play show;
 * they go through the same select, place, pay and confirm flow as a hand card.
 */
export function PlayFromZones({ player }: { readonly player: PlayerView }) {
  const play = useContext(PlayContext);
  if (!play || !player.isViewer) return null;
  const playable = (cards: readonly CardView[]) =>
    cards.filter((card) => !card.hidden && play.reason(card.id) === null);
  const zones = [
    ["Trash", playable(player.trash)],
    ["Banishment", playable(player.banishment)],
  ] as const;
  return (
    <>
      {zones.map(([name, cards]) =>
        cards.length === 0 ? null : (
          <Zone
            key={name}
            area="play-from-zone"
            label={`Playable from ${name}`}
            count={cards.length}
            className={styles.playFromZone}
          >
            <CardList
              cards={cards}
              size="board"
              strip
              playable
              label={`Cards playable from your ${name}`}
            />
          </Zone>
        ),
      )}
    </>
  );
}
