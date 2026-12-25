/**
 * What `/practice` plays, read from its query string: `?seed=<n>` starts a
 * fresh match over the synthetic decks (`&p1=<deck>&p2=<deck>` pick each
 * side's deck, #123), `?scenario=<id>` loads a named
 * scenario (it carries its own seed, so it wins over `?seed=`). Both are
 * deterministic, so E2E runs and shared links reproduce the same table.
 * `&vs=bot` (the default for a seeded match) plays Player 2 with the bot,
 * `&vs=hotseat` keeps both seats on this screen (#123, #132); a scenario is
 * hot-seat unless it asks for the bot.
 */

import type { AutoResolveMode } from "@/lib/sim/client";
import {
  createMatchController,
  createScenarioController,
  BUILT_IN_PRACTICE_DECKS,
  DEFAULT_PRACTICE_DECKS,
  isPracticeDeckId,
  isScenarioId,
  practiceMatchSetup,
  SCENARIO_IDS,
  type MatchController,
  type PracticeDecks,
  type ResumeHistory,
  type SavedPracticeDeck,
  type ScenarioId,
} from "@/lib/sim/client";
import { BOT_LEVELS, isBotLevel, type BotLevel } from "@/lib/sim/ai";
import { rememberPreference } from "@/lib/offline/store";
import type { Seat } from "@/lib/sim/engine";

/** The engine reads the seed as an unsigned 32-bit integer (`seedRng`). */
export const MAX_SEED = 0xffff_ffff;

/** Who plays Player 2: the bot, or a person on the same screen. */
export type PracticeOpponent = "bot" | "hotseat";

export const PRACTICE_OPPONENTS: readonly PracticeOpponent[] = ["bot", "hotseat"];

export type PracticeSetup =
  | {
      readonly kind: "seed";
      readonly seed: number;
      /** Absent: the bot. */
      readonly vs?: PracticeOpponent;
      /** The bot's difficulty; `normal` when absent. */
      readonly level?: BotLevel;
      /** Each side's deck; `DEFAULT_PRACTICE_DECKS` when absent. */
      readonly decks?: PracticeDecks;
      /** Who is the First Player (`?first=p1|p2`); the seed's draw when absent. */
      readonly first?: Seat;
      /**
       * `?setup=auto|interactive` (#606): interactive opens with the battlefield pick,
       * the coin toss and the turn order. Absent: interactive vs the bot without a fixed
       * First Player, automatic otherwise (`effectiveSetup`).
       */
      readonly setup?: "auto" | "interactive";
      /** `?bestOf=3` (#1498): best of 3 against the bot; absent is one game. */
      readonly bestOf?: 3;
    }
  | {
      readonly kind: "scenario";
      readonly id: ScenarioId;
      /** Absent: hot-seat (scenarios are fixtures). */
      readonly vs?: PracticeOpponent;
      /** The bot's difficulty; `normal` when absent. */
      readonly level?: BotLevel;
    };

/** The bot difficulty when neither the URL nor localStorage picks one. */
export const DEFAULT_BOT_LEVEL: BotLevel = "normal";

/** What the player sees for each level. The URL keeps the level id. */
export const BOT_LEVEL_LABELS: Readonly<Record<BotLevel, string>> = {
  facil: "Easy",
  normal: "Normal",
  dificil: "Hard",
  mestre: "Master",
};

export const BOT_LEVEL_STORAGE_KEY = "riftbound.botLevel";
export const BOT_LEVEL_CHANGE_EVENT = "riftbound-bot-level-change";

export function botLevelLabel(level: BotLevel): string {
  return BOT_LEVEL_LABELS[level];
}

/** Reads a level id from storage or a query string, or null when it is not one. */
export function parseBotLevel(value: string | null | undefined): BotLevel | null {
  return isBotLevel(value) ? value : null;
}

/** The level saved in localStorage, or null where storage is missing or blocked. */
export function storedBotLevel(): BotLevel | null {
  if (typeof window === "undefined") return null;
  try {
    return parseBotLevel(window.localStorage.getItem(BOT_LEVEL_STORAGE_KEY));
  } catch {
    return null;
  }
}

/** Remembers the level for the next match without a `?level=`. */
export function storeBotLevel(level: BotLevel): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(BOT_LEVEL_STORAGE_KEY, level);
  } catch {
    // Storage blocked: the URL still carries the level.
  }
  rememberPreference(BOT_LEVEL_STORAGE_KEY, level);
  try {
    window.dispatchEvent(new Event(BOT_LEVEL_CHANGE_EVENT));
  } catch {
    // Sem DOM (testes): só o storage importa.
  }
}

/** The effective level: the URL wins, then the stored one, then normal. */
export function levelOf(setup: PracticeSetup, stored: BotLevel | null = null): BotLevel {
  return setup.level ?? stored ?? DEFAULT_BOT_LEVEL;
}

/** Fills in the stored level when the setup came from a URL without `?level=`. */
export function withStoredLevel(setup: PracticeSetup, stored: BotLevel | null): PracticeSetup {
  if (setup.level !== undefined || stored === null) return setup;
  return { ...setup, level: stored };
}

/** Who plays Player 2 in a setup: the bot for a seeded match, hot-seat for a scenario. */
export function opponentOf(setup: PracticeSetup): PracticeOpponent {
  return setup.vs ?? (setup.kind === "seed" ? "bot" : "hotseat");
}

/** Remembers the bot's "Skip animation" choice between reloads and rematches (#276). */
export const SKIP_ANIMATION_STORAGE_KEY = "riftbound.skipBotAnimation";
export const SKIP_ANIMATION_CHANGE_EVENT = "riftbound-skip-bot-animation-change";

/** The saved skip animation preference; false when missing, blocked or invalid. */
export function storedSkipAnimation(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(SKIP_ANIMATION_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

/** Saves the preference so the next match (and a reload) starts with it. */
export function storeSkipAnimation(skip: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SKIP_ANIMATION_STORAGE_KEY, String(skip));
  } catch {
    // Storage blocked: the choice still applies to this match.
  }
  rememberPreference(SKIP_ANIMATION_STORAGE_KEY, String(skip));
  try {
    window.dispatchEvent(new Event(SKIP_ANIMATION_CHANGE_EVENT));
  } catch {
    // Sem DOM (testes): só o storage importa.
  }
}

/**
 * The "Auto resolve" choice (#641, #1285, #1296): "on" unless the player chose
 * otherwise. The key is the one the old checkbox saved "true"/"false" in, so a
 * checked box reads as On and an unchecked one as Off.
 */
export const AUTO_RESOLVE_STORAGE_KEY = "riftbound.autoResolveTriggers";
export const AUTO_RESOLVE_CHANGE_EVENT = "riftbound-auto-resolve-triggers-change";

export function storedAutoResolve(): AutoResolveMode {
  if (typeof window === "undefined") return "on";
  try {
    const raw = window.localStorage.getItem(AUTO_RESOLVE_STORAGE_KEY);
    if (raw === "off" || raw === "false") return "off";
    return raw === "hold" ? "hold" : "on";
  } catch {
    return "on";
  }
}

export function storeAutoResolve(mode: AutoResolveMode): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(AUTO_RESOLVE_STORAGE_KEY, mode);
  } catch {
    // Storage blocked: the choice still applies to this match.
  }
  rememberPreference(AUTO_RESOLVE_STORAGE_KEY, mode);
  try {
    window.dispatchEvent(new Event(AUTO_RESOLVE_CHANGE_EVENT));
  } catch {
    // Sem DOM (testes): só o storage importa.
  }
}

export type PracticeParams =
  | PracticeSetup
  | { readonly kind: "missing-seed" }
  | { readonly kind: "invalid"; readonly reason: string };

export function parsePracticeParams(
  params: { get(name: string): string | null },
  savedDecks: readonly SavedPracticeDeck[] = [],
): PracticeParams {
  const rawVs = params.get("vs");
  if (rawVs !== null && rawVs !== "" && rawVs !== "bot" && rawVs !== "hotseat") {
    return {
      kind: "invalid",
      reason: `Unknown opponent "${rawVs}". Known opponents: ${PRACTICE_OPPONENTS.join(", ")}.`,
    };
  }
  const explicitVs: PracticeOpponent | null = rawVs === "bot" || rawVs === "hotseat" ? rawVs : null;
  const rawLevel = params.get("level");
  if (rawLevel !== null && rawLevel !== "" && !isBotLevel(rawLevel)) {
    return {
      kind: "invalid",
      reason: `Unknown bot level "${rawLevel}". Known levels: ${BOT_LEVELS.join(", ")}.`,
    };
  }
  const level = parseBotLevel(rawLevel);
  const explicitLevel = level ? ({ level } as const) : null;
  const scenario = params.get("scenario");
  if (scenario !== null) {
    if (isScenarioId(scenario)) {
      return {
        kind: "scenario",
        id: scenario,
        ...(explicitVs ? { vs: explicitVs } : {}),
        ...(explicitLevel ?? {}),
      };
    }
    return {
      kind: "invalid",
      reason: `Unknown scenario "${scenario}". Known scenarios: ${SCENARIO_IDS.join(", ")}.`,
    };
  }
  const seed = params.get("seed");
  if (seed === null || seed === "") return { kind: "missing-seed" };
  const value = /^\d{1,10}$/.test(seed) ? Number(seed) : NaN;
  if (!(value <= MAX_SEED)) {
    return {
      kind: "invalid",
      reason: `Seed "${seed}" is not a whole number from 0 to ${MAX_SEED}.`,
    };
  }
  const rawFirst = params.get("first");
  if (rawFirst !== null && rawFirst !== "" && rawFirst !== "p1" && rawFirst !== "p2") {
    return {
      kind: "invalid",
      reason: `Unknown first player "${rawFirst}". Known values: p1, p2.`,
    };
  }
  const first: Seat | null = rawFirst === "p1" || rawFirst === "p2" ? rawFirst : null;
  const rawSetup = params.get("setup");
  if (rawSetup !== null && rawSetup !== "" && rawSetup !== "interactive" && rawSetup !== "auto") {
    return {
      kind: "invalid",
      reason: `Unknown setup "${rawSetup}". Known setups: auto, interactive.`,
    };
  }
  const decks = { ...DEFAULT_PRACTICE_DECKS };
  let picked = false;
  for (const seat of ["p1", "p2"] as const satisfies readonly Seat[]) {
    const deck = params.get(seat);
    if (deck === null || deck === "") continue;
    if (!isPracticeDeckId(deck) && !savedDecks.some(({ id }) => id === deck)) {
      return {
        kind: "invalid",
        reason: `Unknown deck "${deck}" for ${seat === "p1" ? "Player 1" : "Player 2"}. Choose an available deck in Practice.`,
      };
    }
    decks[seat] = deck;
    picked = true;
  }
  const base: Extract<PracticeSetup, { kind: "seed" }> = {
    kind: "seed",
    seed: value,
    ...(explicitVs ? { vs: explicitVs } : {}),
    ...(explicitLevel ?? {}),
    ...(first ? { first } : {}),
    ...(rawSetup === "interactive" || rawSetup === "auto" ? { setup: rawSetup } : {}),
    // Only the bot plays a series: hot-seat stays one game.
    ...(params.get("bestOf") === "3" && explicitVs !== "hotseat" ? { bestOf: 3 as const } : {}),
  };
  if (picked) return { ...base, decks };
  return base;
}

/**
 * The link that replays a seeded match: `/practice?seed=<n>`, plus each deck
 * that differs from the default and `vs=hotseat` (the bot is the default), so
 * the plain link stays short.
 */
export function practiceHref(
  seed: number,
  decks: PracticeDecks = DEFAULT_PRACTICE_DECKS,
  vs: PracticeOpponent = "bot",
  level: BotLevel = DEFAULT_BOT_LEVEL,
  first?: Seat,
  setup?: "auto" | "interactive",
  bestOf?: 3,
): string {
  const query = new URLSearchParams({ seed: String(seed) });
  if (first) query.set("first", first);
  if (setup) query.set("setup", setup);
  if (bestOf !== undefined && vs === "bot") query.set("bestOf", String(bestOf));
  if (vs !== "bot") query.set("vs", vs);
  if (vs === "bot" && level !== DEFAULT_BOT_LEVEL) query.set("level", level);
  for (const seat of ["p1", "p2"] as const) {
    if (decks[seat] !== DEFAULT_PRACTICE_DECKS[seat]) query.set(seat, decks[seat]);
  }
  return `/practice?${query.toString()}`;
}

/**
 * The link of a Rematch from the history: the match's link without its seed, so
 * `/practice` draws a new one (#677). With nothing else in the query, `new=1`
 * keeps it from reopening the match in progress. A scenario keeps its own link.
 */
export function rematchHref(href: string): string {
  const [path, query = ""] = href.split("?");
  const params = new URLSearchParams(query);
  if (!params.has("seed")) return href;
  params.delete("seed");
  if ([...params].length === 0) params.set(NEW_MATCH_PARAM, "1");
  return `${path}?${params.toString()}`;
}

/** Query flag that asks `/practice` for a new match; dropped once the seed is picked. */
export const NEW_MATCH_PARAM = "new";

/** The deck name the table header shows: a saved deck's name, a starter's name, or the id. */
export function practiceDeckName(
  id: string,
  savedDecks: readonly SavedPracticeDeck[] = [],
): string {
  return (
    savedDecks.find((deck) => deck.id === id)?.name ??
    BUILT_IN_PRACTICE_DECKS.find((deck) => deck.id === id)?.name ??
    id
  );
}

/** Where the match came from, for the table header: the deck name and seed, or the scenario. */
export function practiceSourceLabel(
  setup: PracticeSetup,
  savedDecks: readonly SavedPracticeDeck[] = [],
): string {
  if (setup.kind === "scenario") return `Scenario ${setup.id}`;
  const p1 = setup.decks?.p1 ?? DEFAULT_PRACTICE_DECKS.p1;
  return `${practiceDeckName(p1, savedDecks)} · Seed ${setup.seed}`;
}

/** #666: the player's side alone, without the seed: the deck name, or the scenario. */
export function practiceTitle(
  setup: PracticeSetup,
  savedDecks: readonly SavedPracticeDeck[] = [],
): string {
  if (setup.kind === "scenario") return `Scenario ${setup.id}`;
  return practiceDeckName(setup.decks?.p1 ?? DEFAULT_PRACTICE_DECKS.p1, savedDecks);
}

/** The link that replays a setup as-is (seed or scenario, opponent, level, decks). */
export function practiceSetupHref(setup: PracticeSetup): string {
  const vs = opponentOf(setup);
  if (setup.kind === "seed") {
    return practiceHref(
      setup.seed,
      setup.decks,
      vs,
      setup.level ?? DEFAULT_BOT_LEVEL,
      setup.first,
      setup.setup,
      setup.bestOf,
    );
  }
  const query = new URLSearchParams({ scenario: setup.id });
  if (vs !== "hotseat") query.set("vs", vs);
  if (vs === "bot" && setup.level && setup.level !== DEFAULT_BOT_LEVEL) {
    query.set("level", setup.level);
  }
  return `/practice?${query.toString()}`;
}

/** Whether the setup is a best of 3 against the bot (#1498). */
export function isBotSeries(setup: PracticeSetup): boolean {
  return setup.kind === "seed" && setup.bestOf === 3 && opponentOf(setup) === "bot";
}

/**
 * #606: against the bot, the match opens with the interactive setup (battlefield
 * pick, coin toss, first or second) unless the First Player is fixed (#601) or the
 * link says `?setup=auto` (tests, replays of the old path). Hot-seat stays automatic.
 */
export function effectiveSetup(
  setup: Extract<PracticeSetup, { kind: "seed" }>,
): "auto" | "interactive" {
  if (setup.setup) return setup.setup;
  return opponentOf(setup) === "bot" && !setup.first ? "interactive" : "auto";
}

/** The controller for a setup; p1 is the seat at this screen. */
export function createPracticeController(
  setup: PracticeSetup,
  savedDecks: readonly SavedPracticeDeck[] = [],
  resume?: ResumeHistory,
): MatchController {
  if (setup.kind === "scenario") return createScenarioController(setup.id);
  const decks = setup.decks ?? DEFAULT_PRACTICE_DECKS;
  const { config, defs, rules } = practiceMatchSetup(setup.seed, decks, savedDecks, setup.first);
  return createMatchController({
    config: { ...config, setup: effectiveSetup(setup) },
    defs,
    rules,
    viewer: "p1",
    resume,
  });
}

/** A seed for a match started without one; `random` returns [0, 1). */
export function randomSeed(random: () => number = Math.random): number {
  return Math.floor(random() * (MAX_SEED + 1));
}
