import { STARTER_DECKS } from "@/lib/sim/cards/decks/starters";
import { cardIdOf } from "@/lib/sim/cards/to-card-definition";
import type { StarterMatchRun } from "./starter-match";

/** Fixed independently of the bot seed (0xb07), which never comes from the match seed. */
export const STARTER_SEEDS = Array.from({ length: 20 }, (_, index) => index + 1);
export const MAX_STEPS = 4000;

// Uniform random play spends/recycles runes before saving for expensive cards.
// These gaps are explicit, not evidence that the corresponding scripts work.
// Focused real-intent scenarios cover them in tests/unit/scripts/starter-*.test.ts.
export const RANDOM_GAPS: Readonly<Record<string, string>> = {
  "Annie - Stubborn": "The random bot did not save enough resources for this 4-Energy unit.",
  "Maddened Marauder": "The random bot did not save enough resources for this 5-Energy unit.",
  "Sai Scout": "The random bot did not save enough resources for this 6-Energy unit.",
  Tibbers: "The random bot did not save enough resources for this 8-Energy unit.",
  Firestorm: "The random bot did not save enough resources for this 6-Energy spell.",
  "Garen - Rugged": "The random bot did not save enough resources for this 6-Energy unit.",
  "Garen - Commander": "The random bot did not save enough resources for this 6-Energy unit.",
  "Dune Drake": "The random bot did not save enough resources for this 5-Energy unit.",
  "Petty Officer": "The random bot did not save enough resources for this 5-Energy unit.",
  "Vanguard Attendant": "The random bot did not save enough resources for this 6-Energy unit.",
  Disintegrate: "The random bot never drew it with a legal target and payment available.",
  "Back to Back":
    "The random bot never chose this spell with two legal friendly targets and payment available.",
  "Decisive Strike": "The random bot did not save enough resources for this 5-Energy spell.",
  "Recruit the Vanguard": "The random bot did not save enough resources for this 6-Energy spell.",
};

/** Include setup-only cards explicitly rather than silently dropping them from coverage. */
export function starterCoverage(runs: readonly StarterMatchRun[]) {
  const names = new Map<string, string | null>();
  for (const deck of STARTER_DECKS) {
    names.set(deck.legend, "Placed in the Legend Zone during Setup; not played.");
    for (const name of deck.battlefields)
      names.set(name, "Chosen during Setup; not played from the Main Deck.");
    for (const { name } of deck.runes) names.set(name, "Channeled from the Rune Deck; not played.");
    names.set(deck.champion, null);
    for (const { name } of deck.mainDeck) names.set(name, null);
  }
  names.set("Recruit (token)", null);
  return [...names].map(([name, setupReason]) => ({
    name,
    plays: runs.reduce(
      (total, run) =>
        total +
        (run.played.get(name === "Recruit (token)" ? "token:Recruit" : cardIdOf(name)) ?? 0),
      0,
    ),
    setupReason,
  }));
}

export function printStarterCoverage(label: string, runs: readonly StarterMatchRun[]): void {
  console.info(
    `${label}: ${runs.length} matches, ${runs.reduce((sum, run) => sum + run.steps, 0)} steps\n` +
      starterCoverage(runs)
        .map(
          ({ name, plays, setupReason }) =>
            `${plays}\t${name}${setupReason ? ` (${setupReason})` : ""}`,
        )
        .join("\n"),
  );
}
