/** Partidas bot × bot com decks variados (os da auditoria 5) gravadas como replay (#1384). */
import { heuristicBot, playMatch, randomBot, type Bot } from "@/lib/sim/ai";
import { createMatchReplay, deckListsFromConfig } from "@/lib/sim/replay";
import { auditMatch } from "../../ai/support/audit-deck";

export type BotKind = "heuristic" | "random";

/** A primeira seed a partir de `from` que gera dois decks legais. */
export function auditSeed(from: number) {
  for (let seed = from; ; seed += 1) {
    const match = auditMatch(seed);
    if (match !== undefined) return match;
  }
}

export async function recordedMatch(from: number, kind: BotKind) {
  const { config, defs, seed, legends } = auditSeed(from);
  const bot: Bot = kind === "heuristic" ? heuristicBot : randomBot;
  const match = playMatch(config, defs, { p1: bot, p2: bot }, { maxSteps: 3000, botSeed: seed });
  const replay = await createMatchReplay({
    config,
    defs,
    players: { p1: "Marco", p2: "Rival" },
    deckLists: deckListsFromConfig(config, defs),
    intents: match.log,
    engineVersion: "test",
  });
  return { config, defs, seed, legends, replay, log: match.log };
}
