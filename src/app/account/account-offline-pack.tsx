"use client";

/**
 * Offline pack no `/account` (#1301): os mesmos dois decks com que a mesa do
 * Play abre neste navegador.
 */

import { useMemo } from "react";
import { useLocalDecks } from "@/app/decks/local-deck";
import { readEquippedDeck } from "@/app/play/equipped-deck";
import { localPlayDecks, type PlayDeckView } from "@/app/play/play-decks";
import { botDeck, PLAY_BOT_DECK_STORAGE_KEY, SURPRISE_DECK } from "@/app/play/play-model";
import { useOfflineDeckSnapshot } from "@/components/offline/DeckSnapshotSync";
import { useIsOnline } from "@/components/offline/OfflineProvider";
import { OfflinePack } from "@/components/offline/OfflinePack";

function storedBotDeck(): string | null {
  try {
    const stored = window.localStorage.getItem(PLAY_BOT_DECK_STORAGE_KEY);
    // O sorteio só acontece na mesa: o pacote leva o oponente padrão.
    return stored === SURPRISE_DECK ? null : stored;
  } catch {
    return null;
  }
}

export function AccountOfflinePack({ decks }: { readonly decks: readonly PlayDeckView[] }) {
  const localRecords = useLocalDecks();
  const online = useIsOnline();
  const snapshot = useOfflineDeckSnapshot(!online);
  const all = useMemo(() => {
    const known = new Set(decks.map((deck) => deck.id));
    const extra = online ? [] : (snapshot ?? []).filter((deck) => !known.has(deck.id));
    return [...decks, ...extra, ...localPlayDecks(localRecords ?? [])];
  }, [decks, online, snapshot, localRecords]);
  if (localRecords === null) return null;

  const legal = all.filter((deck) => deck.isLegal);
  const equipped = readEquippedDeck(all.map((deck) => deck.id));
  const you = legal.find((deck) => deck.id === equipped) ?? legal[0];
  if (you === undefined) return null;
  const other = botDeck(storedBotDeck(), all, you.id, 0) ?? you;

  const extraCardNames = localRecords
    .filter((record) => record.id === you.id || record.id === other.id)
    .flatMap(({ list }) => [
      list.legend,
      list.champion,
      ...list.mainDeck.map((entry) => entry.name),
      ...list.runes.map((entry) => entry.name),
      ...(list.sideboard ?? []).map((entry) => entry.name),
      ...list.battlefields,
    ])
    .filter((name) => name !== "");

  return (
    <OfflinePack
      p1={you.id}
      p2={other.id}
      p1Label={you.name}
      p2Label={other.name}
      extraCardNames={extraCardNames}
    />
  );
}
