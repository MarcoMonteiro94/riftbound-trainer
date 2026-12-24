/**
 * Regras da mesa do `/play` (#1301), sem React: modo lembrado, estado do deck,
 * deck do outro lado e o link da partida.
 */

import type { BotLevel } from "@/lib/sim/ai";
import { placementLabel } from "@/lib/sim/cards";
import type { Seat } from "@/lib/sim/engine";
import { rankFor, type RankTierId } from "@/lib/sim/online/ranks";
import { opponentDeckFor, playPracticeHref } from "./equipped-deck";
import type { PlayDeckView } from "./play-decks";

export type PlayMode = "casual" | "ranked" | "friend" | "bot" | "seat";
/** As quatro abas; Online junta Casual e Ranked. */
export type PlayTab = "online" | "friend" | "bot" | "seat";
export type FirstChoice = "random" | "you" | "them";
/** Melhor de 3 ou jogo único (#1488): vale para Casual e para a sala com amigo. */
export type MatchFormat = "bo3" | "bo1";

export const PLAY_MODE_STORAGE_KEY = "riftbound.play.mode";
export const PLAY_BOT_DECK_STORAGE_KEY = "riftbound.play.botDeck";
export const PLAY_SEAT_DECK_STORAGE_KEY = "riftbound.play.seatDeck";
export const PLAY_TUTORIAL_DISMISSED_KEY = "riftbound.play.tutorialDismissed";
export const PLAY_FORMAT_STORAGE_KEY = "riftbound.play.format";
export const SURPRISE_DECK = "surprise";
export const MAIN_DECK_SIZE = 40;

const MODES: readonly PlayMode[] = ["casual", "ranked", "friend", "bot", "seat"];

export function parsePlayMode(stored: string | null, betaAccess: boolean): PlayMode {
  const mode = MODES.find((candidate) => candidate === stored) ?? "casual";
  return mode === "ranked" && !betaAccess ? "casual" : mode;
}

export function tabOf(mode: PlayMode): PlayTab {
  return mode === "casual" || mode === "ranked" ? "online" : mode;
}

export function parsePlayFormat(stored: string | null): MatchFormat {
  return stored === "bo1" ? "bo1" : "bo3";
}

/** O que a mesa pede ao servidor: Ranked é sempre melhor de 3; sem gente do outro lado, um jogo. */
export function bestOfFor(mode: PlayMode, format: MatchFormat): 3 | undefined {
  if (mode === "ranked") return 3;
  return (mode === "casual" || mode === "friend") && format === "bo3" ? 3 : undefined;
}

export const formatName = (bestOf: 3 | undefined) => (bestOf === 3 ? "Best of 3" : "One game");

export const formatCaption = (bestOf: 3 | undefined) =>
  `${formatName(bestOf)}, about ${bestOf === 3 ? 45 : 18} min.`;

export type DeckProblem =
  | { readonly kind: "short"; readonly count: number; readonly missing: number }
  | { readonly kind: "illegal" };

export function deckProblem(deck: PlayDeckView): DeckProblem | null {
  if (deck.isLegal) return null;
  return deck.mainCount < MAIN_DECK_SIZE
    ? { kind: "short", count: deck.mainCount, missing: MAIN_DECK_SIZE - deck.mainCount }
    : { kind: "illegal" };
}

/** "Las Vegas Regional Championship 2026" → "Las Vegas Regional". */
function shortEvent(event: string): string {
  return event.replace(/(\s+(Championship|Open))?(\s+\d{4})?$/, "");
}

/** No /play os decks do catálogo se leem "nome, epíteto", como na Classificação. */
export function playDeckName(deck: Pick<PlayDeckView, "kind" | "name">): string {
  return deck.kind === "starter" || deck.kind === "tournament"
    ? deck.name.replace(" – ", ", ")
    : deck.name;
}

export function deckOrigin(deck: PlayDeckView): string {
  if (deck.tournament !== undefined) {
    const { placement, event } = deck.tournament;
    return `${placementLabel(placement)}, ${shortEvent(event)}`;
  }
  if (deck.kind === "starter") return "Starter deck";
  return deck.kind === "local" ? "Local draft" : "Your deck";
}

/** A chave que o hub online entende; `null` quando o servidor não aceita o deck. */
export function onlineDeckKey(deck: PlayDeckView): string | null {
  return deck.kind === "starter" || deck.kind === "saved" ? `${deck.kind}:${deck.id}` : null;
}

/** O deck do bot ou do Player 2. `roll` é o sorteio de "Surprise me" em [0, 1). */
export function botDeck(
  choice: string | null,
  decks: readonly PlayDeckView[],
  yourId: string,
  roll: number,
): PlayDeckView | undefined {
  const legal = decks.filter((deck) => deck.isLegal);
  if (choice === SURPRISE_DECK) return legal[Math.floor(roll * legal.length)];
  return (
    legal.find((deck) => deck.id === choice) ??
    legal.find((deck) => deck.id === opponentDeckFor(yourId)) ??
    legal[0]
  );
}

const FIRST_SEAT: Readonly<Record<FirstChoice, Seat | undefined>> = {
  random: undefined,
  you: "p1",
  them: "p2",
};

export function matchHref({
  mode,
  you,
  them,
  level,
  first,
}: {
  readonly mode: "bot" | "seat";
  readonly you: string;
  readonly them: string;
  readonly level: BotLevel;
  readonly first: FirstChoice;
}): string {
  return playPracticeHref({
    opponent: mode === "bot" ? "bot" : "hotseat",
    equippedId: you,
    p2: them,
    level,
    first: FIRST_SEAT[first],
  });
}

export interface RankLines {
  readonly tier: RankTierId;
  /** No botão Ranked do desktop: a faixa e os pontos. */
  readonly points: string;
  /** Na linha do celular: a faixa e o que falta. */
  readonly progress: string;
  /** A próxima faixa, quando há uma. */
  readonly next: string | null;
}

export function rankLines(rating: number, games: number): RankLines {
  const rank = rankFor(rating);
  const { name, id } = rank.tier;
  const points = `${name}, ${rating.toLocaleString("en-US")}`;
  const toNext =
    games === 0 || rank.next === null
      ? points
      : `${name}, ${rank.pointsToNext} to ${rank.next.name}`;
  return { tier: id, points, progress: toNext, next: rank.next?.name ?? null };
}
