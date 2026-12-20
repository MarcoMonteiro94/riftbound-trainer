import { describe, expect, it } from "vitest";
import { botInput, botRng, heuristicBot, randomBot, type Bot } from "@/lib/sim/ai";
import {
  deckListToConfig,
  getCardCatalog,
  hasRulesScript,
  legendChampionTags,
  validateDeck,
  type DeckList,
} from "@/lib/sim/cards";
import {
  applyIntent,
  createGame,
  DEFAULT_RULES,
  legalIntents,
  type CardDefinition,
  type CardDefinitionMap,
} from "@/lib/sim/engine";
import { defsOf, makeGame, namedIn, rejectionOf, setPool } from "../scripts/lot-481/helpers";

const bolt: CardDefinition = {
  id: "deflect-bolt",
  name: "Deflect Bolt",
  type: "spell",
  domains: ["fury"],
  energyCost: 1,
  powerCost: [],
  tags: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "enemy" },
        count: { exact: 1 },
        bind: "target",
      },
      { kind: "deal", target: { bound: "target" }, amount: 1 },
    ],
  },
};

const unit = (id: string, keywords: CardDefinition["keywords"] = []): CardDefinition => ({
  id,
  name: id,
  type: "unit",
  domains: ["fury"],
  energyCost: 1,
  powerCost: [],
  might: 2,
  tags: [],
  ...(keywords === undefined ? {} : { keywords }),
});

const deflectUnit = unit("deflect-unit", [{ id: "deflect" }]);
const plainUnit = unit("plain-unit");
const defs = defsOf(bolt, deflectUnit, plainUnit);

const playOffered = (
  game: ReturnType<typeof makeGame>,
  cardId: string,
  definitions: CardDefinitionMap = game.defs,
) =>
  legalIntents(game.state, "p1", definitions).some(
    (intent) => intent.type === "playCard" && intent.cardId === cardId,
  );

describe("a spell with unpayable target costs (#650)", () => {
  it("does not offer playCard when every target's Deflect makes the cost unpayable", () => {
    const game = makeGame(
      {
        p1: { hand: [bolt.id] },
        p2: { base: [deflectUnit.id, deflectUnit.id] },
      },
      defs,
    );
    setPool(game, 1);
    const [spell] = namedIn(game, "p1", "hand", bolt.id);
    expect(playOffered(game, spell!)).toBe(false);
    expect(rejectionOf(() => game.play(bolt.id)).code).toBe("cannot_pay_cost");
    expect(game.state.runePools.p1.energy).toBe(1);
    expect(game.state.pendingDecision).toBeNull();
  });

  it("offers playCard when at least one target is payable, and the decision has a legal decide", () => {
    const game = makeGame(
      {
        p1: { hand: [bolt.id] },
        p2: { base: [deflectUnit.id, plainUnit.id] },
      },
      defs,
    );
    setPool(game, 1);
    const [spell] = namedIn(game, "p1", "hand", bolt.id);
    const [deflect, plain] = [
      namedIn(game, "p2", "base", deflectUnit.id)[0]!,
      namedIn(game, "p2", "base", plainUnit.id)[0]!,
    ];
    expect(playOffered(game, spell!)).toBe(true);
    game.play(bolt.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    const decides = legalIntents(game.state, "p1", game.defs).filter(
      (intent) => intent.type === "decide",
    );
    expect(decides.length).toBeGreaterThan(0);
    expect(rejectionOf(() => game.decide([deflect])).code).toBe("cannot_pay_cost");
    game.decide([plain]);
    expect(game.state.pendingDecision).toBeNull();
  });

  it("pays the base cost plus Deflect when the pool covers it", () => {
    const game = makeGame(
      {
        p1: { hand: [bolt.id] },
        p2: { base: [deflectUnit.id, deflectUnit.id] },
      },
      defs,
    );
    setPool(game, 1, { fury: 1 });
    const [spell] = namedIn(game, "p1", "hand", bolt.id);
    const target = namedIn(game, "p2", "base", deflectUnit.id)[0]!;
    expect(playOffered(game, spell!)).toBe(true);
    game.play(bolt.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    game.decide([target]);
    expect(game.state.pendingDecision).toBeNull();
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.power.fury ?? 0).toBe(0);
  });
});

const catalog = getCardCatalog();
const legends = catalog.filter((card) => card.type === "legend" && hasRulesScript(card.name));

function mulberry32(seed: number) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const shuffled = <T>(items: readonly T[], rng: () => number) => {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j]!, copy[i]!];
  }
  return copy;
};

function auditDeck(name: string, rng: () => number): DeckList | undefined {
  const legend = catalog.find((card) => card.name === name && card.type === "legend")!;
  const domains = new Set(legend.domains);
  const tags = legendChampionTags(legend);
  const scripted = catalog.filter(
    (card) => hasRulesScript(card.name) && card.domains.every((domain) => domains.has(domain)),
  );
  const champions = scripted.filter(
    (card) =>
      card.type === "unit" &&
      card.supertype === "champion" &&
      card.tags.some((tag) => tags.includes(tag)),
  );
  if (champions.length === 0) return undefined;
  const champion = shuffled(champions, rng)[0]!;
  const signatures = shuffled(
    scripted.filter(
      (card) => card.supertype === "signature" && card.tags.some((tag) => tags.includes(tag)),
    ),
    rng,
  ).slice(0, 3);
  const pool = shuffled(
    scripted.filter(
      (card) =>
        ["unit", "gear", "spell"].includes(card.type) &&
        card.supertype !== "token" &&
        card.supertype !== "signature" &&
        card.name !== champion.name,
    ),
    rng,
  );
  const counts = new Map<string, number>();
  let size = 1;
  for (const card of signatures) {
    counts.set(card.name, 1);
    size += 1;
  }
  const units = pool.filter((card) => card.type === "unit");
  const rest = pool.filter((card) => card.type !== "unit");
  let i = 0;
  let j = 0;
  while (size < 40 && (i < units.length || j < rest.length)) {
    const card = (rng() < 0.5 && i < units.length) || j >= rest.length ? units[i++]! : rest[j++]!;
    const count = Math.min(1 + Math.floor(rng() * 3), 40 - size);
    counts.set(card.name, (counts.get(card.name) ?? 0) + count);
    size += count;
  }
  const runes = catalog.filter(
    (card) => card.type === "rune" && card.domains.every((domain) => domains.has(domain)),
  );
  const list: DeckList = {
    legend: legend.name,
    champion: champion.name,
    mainDeck: [...counts].map(([name, count]) => ({ name, count })),
    runes: legend.domains.map((domain) => ({
      name: runes.find((candidate) => candidate.domains.includes(domain))!.name,
      count: 12 / legend.domains.length,
    })),
    battlefields: shuffled(
      scripted.filter((card) => card.type === "battlefield"),
      rng,
    )
      .slice(0, 3)
      .map((card) => card.name),
  };
  return validateDeck(list, catalog).length === 0 ? list : undefined;
}

const cases: readonly { seed: number; bot: Bot }[] = [
  { seed: 90002, bot: heuristicBot },
  { seed: 94007, bot: heuristicBot },
  { seed: 110030, bot: randomBot },
  { seed: 111020, bot: randomBot },
  { seed: 111034, bot: randomBot },
];

describe("a seat always has a legal intent besides concede (#650)", () => {
  it.each(cases)(
    "seed $seed plays to the end",
    ({ seed, bot }) => {
      const rng = mulberry32(seed);
      const la = legends[Math.floor(rng() * legends.length)]!.name;
      const lb = legends[Math.floor(rng() * legends.length)]!.name;
      const first = deckListToConfig(auditDeck(la, rng)!, catalog);
      const second = deckListToConfig(auditDeck(lb, rng)!, catalog);
      const definitions: CardDefinitionMap = { ...second.defs, ...first.defs };
      let state = createGame(
        { seed, mode: "duel", players: { p1: first.config, p2: second.config } },
        definitions,
        DEFAULT_RULES,
      );
      const trusted = { trusted: true } as const;
      let steps = 0;
      for (; state.status.kind !== "finished" && steps < 3000; steps += 1) {
        const legal = {
          p1: legalIntents(state, "p1", definitions, DEFAULT_RULES, trusted),
          p2: legalIntents(state, "p2", definitions, DEFAULT_RULES, trusted),
        };
        const acting = (["p1", "p2"] as const).filter((seat) =>
          legal[seat].some((intent) => intent.type !== "concede"),
        );
        if (
          acting.length === 2 &&
          (state.turn.phase === "battlefield" || state.turn.phase === "mulligan")
        )
          acting.splice(1);
        expect(acting, `seed ${seed} step ${steps}`).toHaveLength(1);
        const seat = acting[0]!;
        const intent = bot.choose(
          botInput(state, seat, definitions, {
            rng: botRng(seed, seat, state.seq),
            rules: DEFAULT_RULES,
            legal: legal[seat],
          }),
        );
        state = applyIntent(state, intent, definitions, DEFAULT_RULES, trusted).state;
      }
      expect(state.status.kind).toBe("finished");
    },
    120_000,
  );
});
