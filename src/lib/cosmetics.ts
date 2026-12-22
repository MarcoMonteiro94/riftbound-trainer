/**
 * Cosméticos premium (F8 #1019, Opção A do craft #1015): playmat e card back
 * são arte geométrica nossa (pack `factory/proposals/cosmetics/assets`,
 * copiado para `public/cosmetics/`), escolhidos na conta e enviados no
 * protocolo online só como enum fechado. Este módulo é puro: sem React,
 * banco, relógio ou DOM.
 */

import { z } from "zod";

/** #1280: área de cosméticos escondida até voltarmos a trabalhar nela; religar é mudar só esta flag. */
export const COSMETICS_ENABLED = false;

export interface CosmeticOption<T extends string> {
  readonly id: T;
  readonly name: string;
  readonly description: string;
  readonly domain: "neutral" | "fury" | "calm" | "mind" | "body" | "chaos" | "order";
  readonly isDefault: boolean;
}

export const PLAYMATS = [
  {
    id: "playmat-archive-gold",
    name: "Archive Gold",
    description: "The default ledger grid in warm gold.",
    domain: "neutral",
    isDefault: true,
  },
  {
    id: "playmat-fury",
    name: "Fury Ember",
    description: "Coal-dark field with a hot diagonal ember seam.",
    domain: "fury",
    isDefault: false,
  },
  {
    id: "playmat-calm",
    name: "Calm Tide",
    description: "Deep tide bands with a slow teal current.",
    domain: "calm",
    isDefault: false,
  },
  {
    id: "playmat-mind",
    name: "Mind Lattice",
    description: "Blueprint lattice in cool arcane blue.",
    domain: "mind",
    isDefault: false,
  },
  {
    id: "playmat-body",
    name: "Body Grove",
    description: "Rooted green strata and clean growth lines.",
    domain: "body",
    isDefault: false,
  },
  {
    id: "playmat-chaos",
    name: "Chaos Prism",
    description: "Shattered violet facets across a dark field.",
    domain: "chaos",
    isDefault: false,
  },
  {
    id: "playmat-order",
    name: "Order Ledger Playmat",
    description: "Measured gold rules and crisp register marks.",
    domain: "order",
    isDefault: false,
  },
] as const satisfies readonly CosmeticOption<string>[];

export const CARDBACKS = [
  {
    id: "cardback-archive-gold",
    name: "Archive Gold",
    description: "The default archive mark on a dark field.",
    domain: "neutral",
    isDefault: true,
  },
  {
    id: "cardback-fury",
    name: "Fury Ember",
    description: "A hot ember seam over charcoal.",
    domain: "fury",
    isDefault: false,
  },
  {
    id: "cardback-calm",
    name: "Calm Tide",
    description: "Teal tide bands under an archive seal.",
    domain: "calm",
    isDefault: false,
  },
  {
    id: "cardback-mind",
    name: "Mind Lattice",
    description: "A cool arcane lattice in blue.",
    domain: "mind",
    isDefault: false,
  },
  {
    id: "cardback-body",
    name: "Body Grove",
    description: "Rooted green strata around the seal.",
    domain: "body",
    isDefault: false,
  },
  {
    id: "cardback-chaos",
    name: "Chaos Prism",
    description: "Violet facets split by a clean diagonal.",
    domain: "chaos",
    isDefault: false,
  },
  {
    id: "cardback-order",
    name: "Order Ledger Card Back",
    description: "Gold rules and a sealed register mark.",
    domain: "order",
    isDefault: false,
  },
] as const satisfies readonly CosmeticOption<string>[];

export const PLAYMAT_IDS = PLAYMATS.map((option) => option.id) as unknown as readonly [
  (typeof PLAYMATS)[number]["id"],
  ...(typeof PLAYMATS)[number]["id"][],
];
export const CARDBACK_IDS = CARDBACKS.map((option) => option.id) as unknown as readonly [
  (typeof CARDBACKS)[number]["id"],
  ...(typeof CARDBACKS)[number]["id"][],
];

export type PlaymatId = (typeof PLAYMATS)[number]["id"];
export type CardbackId = (typeof CARDBACKS)[number]["id"];

export const DEFAULT_PLAYMAT_ID: PlaymatId = "playmat-archive-gold";
export const DEFAULT_CARDBACK_ID: CardbackId = "cardback-archive-gold";

export const playmatIdSchema = z.enum(PLAYMAT_IDS);
export const cardbackIdSchema = z.enum(CARDBACK_IDS);

export interface SeatCosmetics {
  readonly playmat: PlaymatId;
  readonly cardback: CardbackId;
}

export const DEFAULT_SEAT_COSMETICS: SeatCosmetics = Object.freeze({
  playmat: DEFAULT_PLAYMAT_ID,
  cardback: DEFAULT_CARDBACK_ID,
});

export function isPlaymatId(value: unknown): value is PlaymatId {
  return typeof value === "string" && PLAYMATS.some((option) => option.id === value);
}

export function isCardbackId(value: unknown): value is CardbackId {
  return typeof value === "string" && CARDBACKS.some((option) => option.id === value);
}

/** Fallback conservador para qualquer id inválido ou ausente (Archive Gold). */
export function normalizeSeatCosmetics(input: unknown): SeatCosmetics {
  if (typeof input !== "object" || input === null) return DEFAULT_SEAT_COSMETICS;
  const record = input as { playmat?: unknown; cardback?: unknown };
  return {
    playmat: isPlaymatId(record.playmat) ? record.playmat : DEFAULT_PLAYMAT_ID,
    cardback: isCardbackId(record.cardback) ? record.cardback : DEFAULT_CARDBACK_ID,
  };
}

export function playmatOption(id: PlaymatId): (typeof PLAYMATS)[number] {
  return PLAYMATS.find((option) => option.id === id) ?? PLAYMATS[0];
}

export function cardbackOption(id: CardbackId): (typeof CARDBACKS)[number] {
  return CARDBACKS.find((option) => option.id === id) ?? CARDBACKS[0];
}

/** Arquivo SVG público do playmat; o tema claro usa a variante `-light.svg`. */
export function playmatAssetUrl(id: PlaymatId, theme: "dark" | "light" = "dark"): string {
  return `/cosmetics/playmats/${id}${theme === "light" ? "-light" : ""}.svg`;
}

export function cardbackAssetUrl(id: CardbackId): string {
  return `/cosmetics/cardbacks/${id}.svg`;
}
