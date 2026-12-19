import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { botInput, botRng, heuristicBot, playMatch, type BotInput } from "@/lib/sim/ai";
import {
  deckListToConfig,
  findCatalogCard,
  getCardCatalog,
  toCardDefinition,
  type DeckList,
} from "@/lib/sim/cards";
import { BASIC_RUNE_ABILITIES } from "@/lib/sim/scripts/cards";
import { DECK_DEFS } from "@/lib/sim/client/fixtures/decks";
import { buildState } from "../engine/fixtures/build-state";
import {
  cardInstanceId,
  type CardDefinition,
  type CardDefinitionMap,
  type Domain,
} from "@/lib/sim/engine";

function catalogDef(name: string): CardDefinition {
  const card = findCatalogCard(name);
  if (!card) throw new Error(`Missing catalog card "${name}"`);
  return toCardDefinition(card);
}

function runeDef(domain: Domain): CardDefinition {
  return {
    id: `test-${domain}-rune`,
    name: `${domain} rune`,
    type: "rune",
    domains: [domain],
    energyCost: 0,
    powerCost: [],
    tags: [],
    abilities: BASIC_RUNE_ABILITIES,
  };
}

function choose(hand: readonly CardDefinition[], domain: Domain = "calm") {
  const rune = runeDef(domain);
  const defs: CardDefinitionMap = {
    ...DECK_DEFS,
    [rune.id]: rune,
    ...Object.fromEntries(hand.map((def) => [def.id, def])),
  };
  const state = buildState({
    p1: {
      hand: hand.map((def) => def.id),
      runes: Array<string>(4).fill(rune.id),
    },
  });
  const input = botInput(state, "p1", defs, { rng: botRng(1, "p1", state.seq) });
  return { state, input, choice: heuristicBot.choose(input) };
}

describe("#822: the bot plays Equipment with no immediate effect instead of ending the turn", () => {
  it.each([
    ["Doran's Shield", "calm"],
    ["Soul Sword", "calm"],
    ["Hand Hammer", "calm"],
    ["B.F. Sword", "order"],
    ["Brutalizer", "calm"],
    ["Guardian Angel", "calm"],
    ["Sacred Shears", "order"],
    ["Nazuman Ntofo", "body"],
    ["Protector's Shield", "order"],
    ["The Zero Drive", "mind"],
  ] as const)("plays %s from hand with ready Runes", (name, domain) => {
    const def = catalogDef(name);
    const { state, choice } = choose([def], domain);
    expect(choice).toMatchObject({
      type: "playCard",
      seat: "p1",
      cardId: state.players.p1.hand[0],
    });
  });

  it("plays one Equipment from a hand of Doran's Shield, Soul Sword and Hand Hammer", () => {
    const hand = ["Doran's Shield", "Soul Sword", "Hand Hammer"].map(catalogDef);
    const { state, choice } = choose(hand);
    expect(choice.type).toBe("playCard");
    expect(state.players.p1.hand).toContain(
      (choice as { cardId: string }).cardId as (typeof state.players.p1.hand)[number],
    );
  });

  it("keeps playing Equipment in pure heuristic bot × bot matches (azir × akali)", () => {
    const catalog = getCardCatalog();
    const azir = deckListToConfig(
      JSON.parse(
        fs.readFileSync(path.join(process.cwd(), "scripts/play/decks/azir.json"), "utf8"),
      ) as DeckList,
      catalog,
    );
    const akali = deckListToConfig(
      JSON.parse(
        fs.readFileSync(path.join(process.cwd(), "scripts/play/decks/akali.json"), "utf8"),
      ) as DeckList,
      catalog,
    );
    const defs = { ...azir.defs, ...akali.defs };
    for (const seed of [1, 2, 3]) {
      const equipmentPlays: string[] = [];
      const spy = (seat: "p1" | "p2") => ({
        name: "spy",
        choose(input: BotInput) {
          const intent = heuristicBot.choose(input);
          if (intent.type === "playCard") {
            const card = input.view.cards[cardInstanceId(intent.cardId)];
            const def = card ? input.defs[card.defId] : undefined;
            if (def?.type === "gear" && def.keywords?.some((keyword) => keyword.id === "equip")) {
              equipmentPlays.push(`${seat}:${def.name}`);
            }
          }
          return intent;
        },
      });
      const result = playMatch(
        {
          seed,
          mode: "duel",
          players: { p1: azir.config, p2: akali.config },
        },
        defs,
        { p1: spy("p1"), p2: spy("p2") },
        { maxSteps: 4_000, botSeed: seed },
      );
      expect(result.finished, `seed ${seed}`).toBe(true);
      expect(equipmentPlays.length, `seed ${seed}`).toBeGreaterThan(0);
    }
  }, 120_000);
});
