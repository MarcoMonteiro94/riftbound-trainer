/**
 * Fixtures determinísticas da tela de Estatísticas do meta (#1290). Passam em
 * `metaOverviewSchema` / `metaLegendDetailSchema` e mantêm as invariantes do
 * contrato: células inversas, soma das células = games da Legend, espelho fora
 * de games/wins e detalhe coerente com os totais da visão geral.
 */
import { getCardCatalog, STARTER_DECKS } from "../../src/lib/sim/cards";
import type {
  MetaCard,
  MetaCell,
  MetaLegend,
  MetaLegendDetail,
  MetaMirror,
  MetaOverview,
  MetaPopularDeck,
  MetaRecord,
} from "../../src/lib/stats/meta-contract";

function mulberry32(seed: number): () => number {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clampInt = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, Math.round(value)));

export interface MetaFixture {
  readonly overview: MetaOverview;
  readonly details: Readonly<Record<string, MetaLegendDetail>>;
}

const UPDATED_AT = "2031-03-22T10:31:00.000Z";
const SEASON = "2031-03";

function catalogLegendNames(): string[] {
  return getCardCatalog()
    .filter((card) => card.type === "legend")
    .map((card) => card.name);
}

function defaultLegendNames(count = 33): string[] {
  const all = catalogLegendNames();
  const preferred = [
    "Annie - Dark Child",
    "Garen - Might of Demacia",
    "Lux - Lady of Luminosity",
    "Seraphine - Starry-Eyed Songstress",
    "Mordekaiser - Iron Revenant",
    "Miss Fortune - Bounty Hunter",
    "Renata Glasc - Chem-Baroness",
  ];
  const result = [...preferred];
  for (const name of all) {
    if (result.length >= count) break;
    if (!result.includes(name)) result.push(name);
  }
  return result.slice(0, count);
}

function median(values: readonly (number | null)[]): number | null {
  const finite = values.filter(
    (value): value is number => value !== null && Number.isFinite(value),
  );
  if (finite.length === 0) return null;
  const sorted = [...finite].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? Math.round((sorted[middle - 1]! + sorted[middle]!) / 2)
    : Math.round(sorted[middle]!);
}

function logit(x: number): number {
  return 1 / (1 + Math.exp(-x));
}

interface PairOutcome {
  readonly games: number;
  readonly winsA: number;
  readonly firstA: MetaRecord;
  readonly secondA: MetaRecord;
  readonly medianTurns: number | null;
}

function pairOutcome(
  firstGames: number,
  firstWins: number,
  secondGames: number,
  secondWins: number,
  medianTurns: number | null,
): PairOutcome {
  const games = firstGames + secondGames;
  return {
    games,
    winsA: firstWins + secondWins,
    firstA: { games: firstGames, wins: firstWins },
    secondA: { games: secondGames, wins: secondWins },
    medianTurns,
  };
}

function aggregateLegends(
  names: readonly string[],
  pairs: Map<string, PairOutcome>,
  mirrors: readonly MetaMirror[],
  orderMissing: boolean,
  players: (games: number, mirrors: number) => number,
): readonly MetaLegend[] {
  return names.map((legend) => {
    let games = 0;
    let wins = 0;
    let firstGames = 0;
    let firstWins = 0;
    let secondGames = 0;
    let secondWins = 0;
    const turns: (number | null)[] = [];
    for (const opponent of names) {
      if (opponent === legend) continue;
      const outcome = pairs.get(`${legend}\u0000${opponent}`);
      if (!outcome) continue;
      games += outcome.games;
      wins += outcome.winsA;
      firstGames += outcome.firstA.games;
      firstWins += outcome.firstA.wins;
      secondGames += outcome.secondA.games;
      secondWins += outcome.secondA.wins;
      turns.push(outcome.medianTurns);
    }
    const mirror = mirrors.find((entry) => entry.legend === legend) ?? null;
    turns.push(mirror?.medianTurns ?? null);
    const mirrorCount = mirror?.matches ?? 0;
    return {
      legend,
      games,
      wins,
      mirrors: mirrorCount,
      players: players(games, mirrorCount),
      first: orderMissing ? { games: 0, wins: 0 } : { games: firstGames, wins: firstWins },
      second: orderMissing ? { games: 0, wins: 0 } : { games: secondGames, wins: secondWins },
      medianTurns: orderMissing ? null : median(turns),
    };
  });
}

function cardsToCells(pairs: Map<string, PairOutcome>, names: readonly string[]): MetaCell[] {
  const cells: MetaCell[] = [];
  for (const legend of names) {
    for (const opponent of names) {
      if (legend === opponent) continue;
      const outcome = pairs.get(`${legend}\u0000${opponent}`);
      if (!outcome) continue;
      cells.push({
        legend,
        opponent,
        games: outcome.games,
        wins: outcome.winsA,
        first: outcome.firstA,
        second: outcome.secondA,
        medianTurns: outcome.medianTurns,
      });
    }
  }
  return cells;
}

function setPair(
  pairs: Map<string, PairOutcome>,
  a: string,
  b: string,
  outcome: PairOutcome,
  orderMissing: boolean,
): void {
  const zero = { games: 0, wins: 0 };
  pairs.set(`${a}\u0000${b}`, {
    games: outcome.games,
    winsA: outcome.winsA,
    firstA: orderMissing ? zero : outcome.firstA,
    secondA: orderMissing ? zero : outcome.secondA,
    medianTurns: orderMissing ? null : outcome.medianTurns,
  });
  // Perspectiva de b: quem joga primeiro em b é quem joga segundo em a; as
  // vitórias complementam as derrotas do lado a naquele turno.
  const inverseFirst = {
    games: outcome.secondA.games,
    wins: outcome.secondA.games - outcome.secondA.wins,
  };
  const inverseSecond = {
    games: outcome.firstA.games,
    wins: outcome.firstA.games - outcome.firstA.wins,
  };
  pairs.set(`${b}\u0000${a}`, {
    games: outcome.games,
    winsA: outcome.games - outcome.winsA,
    firstA: orderMissing ? zero : inverseFirst,
    secondA: orderMissing ? zero : inverseSecond,
    medianTurns: orderMissing ? null : outcome.medianTurns,
  });
}

function buildStarterDeck(): {
  main: MetaPopularDeck["main"];
  runes: MetaPopularDeck["runes"];
  battlefields: MetaPopularDeck["battlefields"];
  champion: string;
} {
  const starter = STARTER_DECKS[0]!;
  const main = starter.mainDeck.map((entry) => ({ card: entry.name, copies: entry.count }));
  return {
    champion: starter.champion,
    main,
    runes: starter.runes.map((entry) => ({ card: entry.name, copies: entry.count })),
    battlefields: starter.battlefields.map((card) => ({ card, copies: 1 })),
  };
}

function popularDecksFor(legend: MetaLegend, lists: number): MetaPopularDeck[] {
  if (lists === 0) return [];
  const deck = buildStarterDeck();
  const winRate = legend.games === 0 ? 0.5 : legend.wins / legend.games;
  const make = (index: number, games: number, players: number): MetaPopularDeck => ({
    champion: deck.champion,
    players,
    games,
    wins: clampInt(games * (winRate + (index === 0 ? 0.03 : -0.02)), 0, games),
    main: deck.main,
    runes: deck.runes,
    battlefields: deck.battlefields,
  });
  return [
    make(0, Math.max(20, Math.round(lists * 1.4)), 9),
    make(1, Math.max(20, Math.round(lists * 0.7)), 5),
  ];
}

function cardsFor(legend: MetaLegend, lists: number): MetaCard[] {
  if (lists === 0) return [];
  const starter = STARTER_DECKS[0]!;
  const names: string[] = [];
  for (const entry of starter.mainDeck) if (!names.includes(entry.name)) names.push(entry.name);
  const catalog = getCardCatalog();
  for (const card of catalog) {
    if (names.length >= 17) break;
    if (["unit", "gear", "spell"].includes(card.type) && !names.includes(card.name))
      names.push(card.name);
  }
  const shares = [
    0.97, 0.94, 0.9, 0.86, 0.82, 0.78, 0.74, 0.7, 0.66, 0.62, 0.58, 0.54, 0.48, 0.42, 0.36, 0.3,
    0.24,
  ];
  return names.slice(0, 17).map((card, index) => {
    const share = shares[index] ?? 0.2;
    const cardLists = Math.max(1, Math.round(lists * share));
    const original = starter.mainDeck.find((entry) => entry.name === card)?.count ?? 2;
    let c1: number;
    let c2: number;
    let c3: number;
    if (original >= 3) {
      c3 = Math.round(cardLists * 0.9);
      c2 = Math.round(cardLists * 0.07);
      c1 = Math.max(0, cardLists - c2 - c3);
    } else if (original === 2) {
      c2 = Math.round(cardLists * 0.62);
      c3 = Math.round(cardLists * 0.28);
      c1 = Math.max(0, cardLists - c2 - c3);
    } else {
      c1 = Math.round(cardLists * 0.68);
      c2 = Math.round(cardLists * 0.24);
      c3 = Math.max(0, cardLists - c1 - c2);
    }
    return {
      card,
      lists: cardLists,
      copies: [c1, c2, c3],
      totalCopies: c1 + 2 * c2 + 3 * c3,
    };
  });
}

function handsFor(legend: MetaLegend, lists: number, old: boolean): MetaLegendDetail["hands"] {
  if (old || lists === 0) return { tracked: 0, keptAll: 0, cards: [] };
  const tracked = lists;
  const cards = cardsFor(legend, lists);
  const handCards = cards.slice(0, 8).map((entry, index) => {
    if (index < 4) {
      const opening = Math.round(tracked * (0.3 - index * 0.03));
      const returned = Math.round(tracked * (0.06 - index * 0.01));
      const kept = Math.min(tracked, opening + Math.round(tracked * (0.12 - index * 0.02)));
      return { card: entry.card, opening, returned: Math.max(0, returned), kept };
    }
    const opening = Math.round(tracked * 0.27);
    const returned = Math.round(tracked * (0.18 - (index - 4) * 0.02));
    const kept = Math.max(0, opening - Math.round(tracked * (0.14 - (index - 4) * 0.02)));
    return { card: entry.card, opening, returned: Math.max(0, returned), kept };
  });
  return { tracked, keptAll: Math.round(tracked * 0.46), cards: handCards };
}

function makeDetail(overview: MetaOverview, legend: MetaLegend, old: boolean): MetaLegendDetail {
  const lists = old ? 0 : legend.games;
  const cards = cardsFor(legend, lists);
  const starter = STARTER_DECKS[0]!;
  return {
    period: overview.period,
    season: overview.season,
    mode: overview.mode,
    periodLabel: overview.periodLabel,
    updatedAt: overview.updatedAt,
    legend: legend.legend,
    lists,
    cards,
    battlefields:
      lists === 0
        ? []
        : starter.battlefields.map((card, index) => ({
            card,
            lists: Math.max(1, Math.round(lists * [0.86, 0.71, 0.48][index]!)),
          })),
    hands: handsFor(legend, lists, old),
    popularDecks: popularDecksFor(legend, lists),
  };
}

function detailsFor(overview: MetaOverview, old: boolean): Record<string, MetaLegendDetail> {
  const details: Record<string, MetaLegendDetail> = {};
  for (const legend of overview.legends) {
    details[legend.legend] = makeDetail(overview, legend, old);
  }
  return details;
}

function makeOverviewHeader(
  overrides: Partial<
    Pick<MetaOverview, "period" | "season" | "mode" | "periodLabel" | "updatedAt">
  >,
): Pick<MetaOverview, "period" | "season" | "mode" | "periodLabel" | "updatedAt"> {
  const period = overrides.period ?? "season";
  const mode = overrides.mode ?? "ranked";
  const season = overrides.season ?? (period === "season" ? SEASON : null);
  return {
    period,
    season,
    mode,
    periodLabel:
      overrides.periodLabel ??
      (period === "7d"
        ? "Last 7 days (UTC)"
        : period === "30d"
          ? "Last 30 days (UTC)"
          : period === "season"
            ? "March 2031 (UTC)"
            : "All time (UTC)"),
    updatedAt: overrides.updatedAt ?? UPDATED_AT,
  };
}

function assemble(
  header: Pick<MetaOverview, "period" | "season" | "mode" | "periodLabel" | "updatedAt">,
  names: readonly string[],
  pairs: Map<string, PairOutcome>,
  mirrors: readonly MetaMirror[],
  orderMissing: boolean,
  players: (games: number, mirrors: number) => number,
  matchesOverride?: number,
  playersOverride?: number,
): MetaFixture {
  const legends = aggregateLegends(names, pairs, mirrors, orderMissing, players);
  const cells = cardsToCells(pairs, names);
  const totalGames = legends.reduce((sum, legend) => sum + legend.games, 0);
  const mirrorMatches = mirrors.reduce((sum, mirror) => sum + mirror.matches, 0);
  const matches = matchesOverride ?? Math.round(totalGames / 2 + mirrorMatches);
  const overview: MetaOverview = {
    ...header,
    matches,
    players: playersOverride ?? Math.max(1, Math.round(matches * 0.08)),
    legends: [...legends],
    cells,
    mirrors: [...mirrors],
  };
  return { overview, details: detailsFor(overview, orderMissing) };
}

export interface DefaultFixtureOptions {
  readonly mode?: MetaOverview["mode"];
  readonly period?: MetaOverview["period"];
  readonly season?: string | null;
  readonly volume?: number;
  readonly seed?: number;
  readonly updatedAt?: string;
  readonly old?: boolean;
  readonly legendCount?: number;
}

/** Fixture padrão (~30 Legends, números variados, espelhos e detalhe completo). */
export function makeDefaultMetaFixture(options: DefaultFixtureOptions = {}): MetaFixture {
  const header = makeOverviewHeader({
    mode: options.mode,
    period: options.period,
    season: options.season,
    updatedAt: options.updatedAt,
  });
  const names = defaultLegendNames(options.legendCount ?? 32);
  const random = mulberry32(options.seed ?? 812);
  const normal = () =>
    Math.sqrt(-2 * Math.log(random() + 1e-9)) * Math.cos(6.283185307179586 * random());
  const volume = options.volume ?? 14_000;
  const weights = names.map((_, index) => (1 / (index + 2.2) ** 0.95) * Math.exp(0.12 * normal()));
  const totalWeight = weights.reduce((sum, value) => sum + value, 0);
  const strengths = names.map((_, index) => (14 - index) * 0.035 + 0.17 * normal());
  strengths[0] = 0.32;
  strengths[1] = 0.24;
  strengths[2] = 0.2;
  if (names[8] !== undefined) strengths[8] = -0.3;
  const firstEdge = names.map(() => 0.12 + 0.16 * normal());
  const matchup = new Map<string, number>();
  for (let i = 0; i < names.length; i += 1) {
    for (let j = i + 1; j < names.length; j += 1) {
      const value = 0.3 * normal();
      matchup.set(`${names[i]}\u0000${names[j]}`, value);
      matchup.set(`${names[j]}\u0000${names[i]}`, -value);
    }
  }

  const pairs = new Map<string, PairOutcome>();
  const orderMissing = options.old === true;
  for (let i = 0; i < names.length; i += 1) {
    for (let j = i + 1; j < names.length; j += 1) {
      const a = names[i]!;
      const b = names[j]!;
      const expected = volume * ((weights[i]! * weights[j]!) / (totalWeight * totalWeight)) * 2;
      const games = Math.max(0, Math.round(expected + 0.35 * normal()));
      if (games === 0) {
        setPair(pairs, a, b, pairOutcome(0, 0, 0, 0, null), orderMissing);
        continue;
      }
      const edge = matchup.get(`${a}\u0000${b}`) ?? 0;
      const firstGames = Math.floor(games / 2);
      const secondGames = games - firstGames;
      const firstWinRate = logit(strengths[i]! - strengths[j]! + edge + firstEdge[i]!);
      const secondWinRate = logit(strengths[i]! - strengths[j]! + edge - firstEdge[j]!);
      const firstWins = clampInt(firstGames * firstWinRate, 0, firstGames);
      const secondWins = clampInt(secondGames * secondWinRate, 0, secondGames);
      setPair(
        pairs,
        a,
        b,
        pairOutcome(firstGames, firstWins, secondGames, secondWins, 6 + Math.round(4 * random())),
        orderMissing,
      );
    }
  }

  const mirrors: MetaMirror[] = [];
  const mirrorSpecs = [
    { index: 0, matches: 15, firstWins: 8 },
    { index: 1, matches: 24, firstWins: 11 },
    { index: 2, matches: 6, firstWins: 4 },
  ];
  for (const spec of mirrorSpecs) {
    const legend = names[spec.index];
    if (legend === undefined) continue;
    mirrors.push({
      legend,
      matches: spec.matches,
      first: orderMissing ? { games: 0, wins: 0 } : { games: spec.matches, wins: spec.firstWins },
      medianTurns: orderMissing ? null : 8,
    });
  }

  return assemble(header, names, pairs, mirrors, orderMissing, (games, mirrorCount) =>
    Math.max(1, Math.round((games + mirrorCount) / 3.4)),
  );
}

/** Fixture do estado "Poucas partidas": todas as Legends abaixo de 20 jogos. */
export function makeFewMatchesFixture(): MetaFixture {
  const header = makeOverviewHeader({});
  const names = ["Annie - Dark Child", "Garen - Might of Demacia", "Lux - Lady of Luminosity"];
  const pairs = new Map<string, PairOutcome>();
  setPair(pairs, names[0]!, names[1]!, pairOutcome(2, 2, 2, 0, 8), false);
  setPair(pairs, names[0]!, names[2]!, pairOutcome(2, 1, 1, 1, 7), false);
  setPair(pairs, names[1]!, names[2]!, pairOutcome(1, 0, 1, 1, 9), false);
  const mirrors: MetaMirror[] = [
    { legend: names[0]!, matches: 2, first: { games: 2, wins: 1 }, medianTurns: 8 },
  ];
  return assemble(header, names, pairs, mirrors, false, () => 2);
}

/** Fixture do estado "Uma só Legend": só espelhos, grupos vazios somem. */
export function makeOneLegendFixture(): MetaFixture {
  const header = makeOverviewHeader({});
  const names = ["Annie - Dark Child"];
  const mirrors: MetaMirror[] = [
    { legend: names[0]!, matches: 31, first: { games: 31, wins: 17 }, medianTurns: 8 },
  ];
  return assemble(header, names, new Map(), mirrors, false, () => 6, 31, 9);
}

/** Fixture do estado "Zero partidas". */
export function makeEmptyMetaFixture(): MetaFixture {
  const header = makeOverviewHeader({});
  return {
    overview: {
      ...header,
      matches: 0,
      players: 0,
      legends: [],
      cells: [],
      mirrors: [],
    },
    details: {},
  };
}

/** Fixture do estado "Dado faltando": partidas antigas sem ordem, lista nem mão. */
export function makeOldMatchesFixture(): MetaFixture {
  return makeDefaultMetaFixture({ old: true, seed: 1290, legendCount: 12 });
}

/** Fixture com a Legend de nome longo (Seraphine) no topo. */
export function makeLongNameFixture(): MetaFixture {
  const header = makeOverviewHeader({});
  const names = [
    "Seraphine - Starry-Eyed Songstress",
    "Jarvan IV - Exemplar of Demacia",
    "Annie - Dark Child",
  ];
  const pairs = new Map<string, PairOutcome>();
  setPair(pairs, names[0]!, names[1]!, pairOutcome(12, 8, 12, 6, 8), false);
  setPair(pairs, names[0]!, names[2]!, pairOutcome(14, 9, 10, 4, 7), false);
  setPair(pairs, names[1]!, names[2]!, pairOutcome(11, 6, 11, 5, 9), false);
  return assemble(header, names, pairs, [], false, (games) => Math.max(1, Math.round(games / 3)));
}

/** Detalhe de uma Legend a partir da fixture; útil para rotas mockadas. */
export function fixtureDetail(fixture: MetaFixture, legend: string): MetaLegendDetail | null {
  return fixture.details[legend] ?? null;
}
