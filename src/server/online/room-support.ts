/**
 * Helpers puros do servidor online: hash de token, código de sala, geração
 * de ids, reconstrução de definições e relógio padrão.
 */

import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { deckListToConfig, getCardCatalog, type DeckList } from "@/lib/sim/cards";
import type { CardDefinitionMap, Seat } from "@/lib/sim/engine";
import type { CardArtMap } from "@/lib/sim/cards";
import { DEFAULT_SEAT_COSMETICS, normalizeSeatCosmetics } from "@/lib/cosmetics";
import { publicDeckSummary, type ResolvedDeck } from "@/lib/sim/online";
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

export function resolvedFromMatch(
  seat: Seat,
  list: DeckList,
  config: ResolvedDeck["config"],
  catalog: ReturnType<typeof getCardCatalog>,
  decor: {
    readonly cosmetics?: unknown;
    readonly cardArts?: CardArtMap;
  } = {},
): ResolvedDeck {
  const converted = deckListToConfig(list, catalog);
  const name = seat === "p1" ? "Player 1 deck" : "Player 2 deck";
  return {
    choice: { kind: "list", list },
    name,
    list,
    config,
    defs: converted.defs,
    unscriptedCount: converted.unscriptedCount,
    summary: publicDeckSummary(list, name),
    cosmetics:
      decor.cosmetics === undefined
        ? DEFAULT_SEAT_COSMETICS
        : normalizeSeatCosmetics(decor.cosmetics),
    cardArts: decor.cardArts ?? {},
  };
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
