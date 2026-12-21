/**
 * Helpers puros do servidor online: hash de token, código de sala, geração
 * de ids, reconstrução de definições e relógio padrão.
 */

import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { STARTER_DECKS, deckListToConfig, getCardCatalog, type DeckList } from "@/lib/sim/cards";
import type { CardDefinitionMap, Seat } from "@/lib/sim/engine";
import type { CardArtMap } from "@/lib/sim/cards";
import { DEFAULT_SEAT_COSMETICS, normalizeSeatCosmetics } from "@/lib/cosmetics";
import {
  MAX_NAME_LENGTH,
  deckMetaFromResolved,
  publicDeckSummary,
  type DeckChoice,
  type DeckMeta,
  type ResolvedDeck,
  type RoomDeckSnapshot,
} from "@/lib/sim/online";
import type { RoomScheduleHandle } from "./room-types";

export const SEATS: readonly Seat[] = ["p1", "p2"];

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 8;
const TOKEN_BYTES = 32;

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function defaultNewToken(): string {
  return randomBytes(TOKEN_BYTES).toString("base64url");
}

export function defaultNewCode(): string {
  let code = "";
  for (let i = 0; i < CODE_LENGTH; i += 1) {
    code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  }
  return code;
}

/** Rebuilds match definitions from persisted deck lists (rehydration after a restart). */
export function reconstructDefs(lists: Readonly<Record<Seat, DeckList>>): CardDefinitionMap {
  const catalog = getCardCatalog();
  const p1 = deckListToConfig(lists.p1, catalog);
  const p2 = deckListToConfig(lists.p2, catalog);
  return { ...p1.defs, ...p2.defs };
}

/** Rebuilds the deck choice from persisted `deckMeta` (rehydration after restart). */
export function choiceFromDeckMeta(meta: DeckMeta, list: DeckList): DeckChoice {
  if (meta.source === "saved" && meta.deckId !== null) return { kind: "saved", id: meta.deckId };
  if (meta.source === "starter") {
    const starter = STARTER_DECKS.find(
      (candidate) =>
        candidate.name === meta.name ||
        (candidate.legend === meta.legend && candidate.champion === meta.champion),
    );
    if (starter?.id === "annie" || starter?.id === "garen") {
      return { kind: "starter", id: starter.id };
    }
  }
  return { kind: "list", list };
}

export function resolvedFromMatch(
  seat: Seat,
  list: DeckList,
  config: ResolvedDeck["config"],
  catalog: ReturnType<typeof getCardCatalog>,
  decor: {
    readonly cosmetics?: unknown;
    readonly cardArts?: CardArtMap;
    readonly deckMeta?: DeckMeta;
  } = {},
): ResolvedDeck {
  const converted = deckListToConfig(list, catalog);
  const meta = decor.deckMeta;
  const name = meta?.name ?? (seat === "p1" ? "Player 1 deck" : "Player 2 deck");
  return {
    choice: meta === undefined ? { kind: "list", list } : choiceFromDeckMeta(meta, list),
    name,
    list,
    config,
    defs: converted.defs,
    unscriptedCount: converted.unscriptedCount,
    summary:
      meta === undefined
        ? publicDeckSummary(list, name)
        : { name: meta.name, legend: meta.legend, champion: meta.champion },
    cosmetics:
      decor.cosmetics === undefined
        ? DEFAULT_SEAT_COSMETICS
        : normalizeSeatCosmetics(decor.cosmetics),
    cardArts: decor.cardArts ?? {},
  };
}

/** Serializa o deck resolvido do lobby para sobreviver ao reload/reidratação (#1119). */
export function snapshotFromResolved(deck: ResolvedDeck): RoomDeckSnapshot {
  return {
    list: deck.list,
    meta: deckMetaFromResolved(deck),
    cosmetics: deck.cosmetics,
    cardArts: deck.cardArts,
  };
}

/** Reconstrói o deck do lobby persistido na sala sem consultar banco/deck salvo. */
export function resolvedFromSnapshot(
  seat: Seat,
  snapshot: RoomDeckSnapshot,
  catalog: ReturnType<typeof getCardCatalog> = getCardCatalog(),
): ResolvedDeck {
  const converted = deckListToConfig(snapshot.list, catalog);
  return resolvedFromMatch(seat, snapshot.list, converted.config, catalog, {
    cosmetics: snapshot.cosmetics,
    cardArts: snapshot.cardArts,
    deckMeta: snapshot.meta,
  });
}

export function sameTokenHash(token: string, storedHash: string): boolean {
  const left = Buffer.from(hashToken(token), "hex");
  const right = Buffer.from(storedHash, "hex");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function defaultSchedule(callback: () => void, ms: number): RoomScheduleHandle {
  const timer = setTimeout(callback, ms);
  timer.unref?.();
  return {
    cancel(): void {
      clearTimeout(timer);
    },
  };
}

/** Nome do assento: o escolhido pelo cliente, senão o nome verificado da conta. */
export function resolveSeatName(
  provided: string | undefined,
  accountDisplayName: string | undefined,
): string | undefined {
  for (const candidate of [provided, accountDisplayName]) {
    const trimmed = candidate?.trim();
    if (trimmed !== undefined && trimmed !== "") return trimmed.slice(0, MAX_NAME_LENGTH);
  }
  return undefined;
}
