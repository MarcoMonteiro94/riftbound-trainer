/**
 * Leitura só do servidor para o painel de evolução das personas (#1393):
 * devolve os dados prontos para a tela a partir de `persona_measurements`
 * (0019 + 0020), `persona_versions` (0017) e dos pontos Ranked guardados em
 * `ranked_matches` (sem tabela nova).
 *
 * - Média do grupo por bot com peso igual por deck do bot (`deckWinRate`).
 * - Diferença pareada por persona e bot contra a versão anterior, quando a
 *   medição é comparável (mesma régua, mesmos pares, mesmo jogador); sem versão
 *   comparável fica `null`, nunca zero.
 * - Versão só com pesos novos na heurística herda a medição da anterior e sai
 *   com `noEffectOnPlay: true`; troca de deck não herda.
 * - Histórico de réguas com uma impressão por bot, decks e seeds: se só decks
 *   ou seeds mudarem, a leitura diz isso.
 * - Pontos Ranked por persona e data, numa consulta só (sem N+1).
 * - Sem a 0019 ou a 0020, devolve tudo vazio, sem erro.
 */
import { BOT_LEVELS, type BotLevel } from "@/lib/sim/ai";
import {
  listAllPersonaVersions,
  listPersonaMeasurementRounds,
  listPersonaRankedPoints,
  type PersonaMeasurementRound,
  type PersonaMeasurementsDb,
  type PersonaRankedPoint,
} from "@/lib/db/persona-measurements";
import type { PersonaVersionRecord } from "@/lib/sim/online/persona-versions";
import { wilsonInterval, type Interval } from "./learning";
import { PERSONAS, findPersona } from "./catalog";
import type { PersonaStyleId } from "./style";
import { summarizeGroup, type RulerDeckResult, type RulerPlayerName, type RulerRow } from "./ruler";
import { catalogVersion } from "./versions";

export interface PersonaEvolutionPaired {
  readonly version: number;
  readonly games: number;
  readonly difference: number;
  readonly interval: Interval;
}

export interface PersonaEvolutionDeckResult extends RulerDeckResult {
  readonly winRate: number;
}

export interface PersonaEvolutionMeasurement {
  readonly rulerVersion: string;
  readonly roundId: string | null;
  readonly player: string;
  readonly botLevel: string;
  readonly deckId: string;
  readonly pairs: number | null;
  readonly decksCovered: number;
  readonly botDecks: readonly number[];
  readonly deckResults: readonly PersonaEvolutionDeckResult[];
  readonly games: number;
  readonly wins: number;
  readonly unfinished: number;
  readonly winRate: number;
  readonly interval: Interval;
  readonly avgTurns: number;
  readonly avgPoints: number;
  readonly avgBotPoints: number;
  readonly paired: PersonaEvolutionPaired | null;
  readonly inheritedFromVersion: number | null;
  readonly noEffectOnPlay: boolean;
  readonly measuredAt: number;
}

export interface PersonaEvolutionVersion {
  readonly version: number;
  readonly deckId: string;
  readonly weights: Readonly<Record<string, number>> | null;
  readonly reason: string | null;
  readonly previousVersion: number | null;
  readonly createdAt: number | null;
  readonly measurements: readonly PersonaEvolutionMeasurement[];
}

export interface PersonaEvolutionPersona {
  readonly personaId: string;
  readonly nick: string;
  readonly styleId: PersonaStyleId | null;
  readonly deckId: string;
  readonly versions: readonly PersonaEvolutionVersion[];
  readonly points: readonly PersonaRankedPoint[];
}

export interface PersonaEvolutionBotRound {
  readonly player: string;
  readonly botLevel: string;
  readonly rulerVersion: string;
  readonly roundId: string | null;
  readonly measuredAt: number;
  readonly pairs: number | null;
  readonly personas: number;
  readonly games: number;
  readonly wins: number;
  /** Média das personas do grupo (cada persona pesa igual). */
  readonly winRate: number;
  /** Média por deck do bot: cada um dos decks pesa igual (65/51/52/50 na primeira medição). */
  readonly deckWinRate: number;
  readonly interval: Interval;
  readonly margin: number;
  readonly decksCovered: number;
  readonly deckResults: readonly PersonaEvolutionDeckResult[];
}

export interface PersonaEvolutionGroupRound {
  readonly player: string;
  readonly rulerVersion: string;
  readonly roundId: string | null;
  readonly measuredAt: number;
  readonly pairs: number | null;
  readonly personas: number;
  readonly bots: readonly string[];
  readonly games: number;
  readonly wins: number;
  readonly winRate: number;
  /** Média dos bots, cada bot com o seu `deckWinRate`. */
  readonly deckWinRate: number;
  readonly byBot: readonly PersonaEvolutionBotRound[];
}

export interface PersonaRulerVersionSummary {
  readonly rulerVersion: string;
  readonly previousRulerVersion: string | null;
  readonly comparable: boolean;
  readonly bots: Readonly<Record<string, string>>;
  readonly decks: string | null;
  readonly seeds: string | null;
  readonly changedBots: readonly BotLevel[];
  readonly changedDecks: boolean;
  readonly changedSeeds: boolean;
  readonly firstMeasuredAt: number;
  readonly lastMeasuredAt: number;
  readonly rounds: readonly string[];
}

export interface PersonaEvolution {
  /** `false` sem a migration 0019 ou sem a 0020; as listas ficam vazias. */
  readonly available: boolean;
  readonly rulers: readonly PersonaRulerVersionSummary[];
  readonly personas: readonly PersonaEvolutionPersona[];
  readonly bots: readonly PersonaEvolutionBotRound[];
  readonly group: readonly PersonaEvolutionGroupRound[];
  readonly rankedPoints: readonly {
    readonly personaId: string;
    readonly points: readonly PersonaRankedPoint[];
  }[];
}

export interface PersonaEvolutionReadOptions {
  readonly rulerVersion?: string;
  readonly player?: RulerPlayerName;
}

function emptyEvolution(available: boolean): PersonaEvolution {
  return { available, rulers: [], personas: [], bots: [], group: [], rankedPoints: [] };
}

function versionKey(row: PersonaMeasurementRound): string {
  return [row.rulerVersion, row.player, row.botLevel, row.pairs ?? ""].join("|");
}

function roundKey(row: PersonaMeasurementRound): string {
  return [row.player, row.rulerVersion, row.roundId ?? "-"].join("|");
}

function measurementView(row: PersonaMeasurementRound): PersonaEvolutionMeasurement {
  const deckResults = row.deckResults.map((deck) => ({
    ...deck,
    winRate: deck.games === 0 ? 0 : deck.wins / deck.games,
  }));
  const botDecks =
    row.botDecks.length > 0 ? row.botDecks : deckResults.map((deck) => deck.deckIndex);
  const inherited = row.inheritedFromVersion !== null;
  const paired =
    inherited ||
    row.pairedVersion === null ||
    row.pairedGames === null ||
    row.pairedGames <= 0 ||
    row.pairedDifference === null ||
    row.pairedCiLow === null ||
    row.pairedCiHigh === null
      ? null
      : {
          version: row.pairedVersion,
          games: row.pairedGames,
          difference: row.pairedDifference,
          interval: { low: row.pairedCiLow, high: row.pairedCiHigh },
        };
  return {
    rulerVersion: row.rulerVersion,
    roundId: row.roundId,
    player: row.player,
    botLevel: row.botLevel,
    deckId: row.deckId,
    pairs: row.pairs,
    decksCovered: deckResults.length > 0 ? deckResults.length : botDecks.length,
    botDecks,
    deckResults,
    games: row.games,
    wins: row.wins,
    unfinished: row.unfinished,
    winRate: row.games === 0 ? 0 : row.wins / row.games,
    interval: wilsonInterval(row.wins, row.games),
    avgTurns: row.avgTurns,
    avgPoints: row.avgPoints,
    avgBotPoints: row.avgBotPoints,
    paired,
    inheritedFromVersion: row.inheritedFromVersion,
    noEffectOnPlay: row.noEffectOnPlay || inherited,
    measuredAt: row.measuredAt,
  };
}

function toRulerRow(row: PersonaMeasurementRound): RulerRow {
  return {
    rulerVersion: row.rulerVersion,
    personaId: row.personaId,
    personaVersion: row.personaVersion,
    deckId: row.deckId,
    player: row.player as RulerPlayerName,
    level: row.botLevel as BotLevel,
    games: row.games,
    wins: row.wins,
    unfinished: row.unfinished,
    botDecks: row.botDecks,
    deckResults: row.deckResults as readonly RulerDeckResult[],
    winRate: row.games === 0 ? 0 : row.wins / row.games,
    interval: wilsonInterval(row.wins, row.games),
    avgTurns: row.avgTurns,
    avgPoints: row.avgPoints,
    avgBotPoints: row.avgBotPoints,
    paired: null,
    inheritedFromVersion: row.inheritedFromVersion,
    noEffectOnPlay: row.noEffectOnPlay,
  };
}

function deckIdOf(
  version: number,
  record: PersonaVersionRecord | undefined,
  rows: readonly PersonaMeasurementRound[],
  catalogDeckId: string | undefined,
): string | undefined {
  if (record !== undefined) return record.deckId;
  if (rows.length > 0) return rows[0]!.deckId;
  if (version === 0) return catalogDeckId;
  return undefined;
}

function inheritVersionRows(
  version: number,
  current: Map<string, PersonaMeasurementRound>,
  previous: Map<string, PersonaMeasurementRound> | undefined,
  previousVersion: number,
  currentDeck: string | undefined,
  previousDeck: string | undefined,
): void {
  if (previous === undefined || previousVersion < 0 || previousVersion >= version) return;
  if (currentDeck === undefined || previousDeck === undefined || currentDeck !== previousDeck) {
    return;
  }
  for (const [key, prevRow] of previous) {
    if (prevRow.player !== "heuristic") continue;
    const inherited = {
      personaVersion: version,
      deckId: currentDeck,
      pairedVersion: null,
      pairedGames: null,
      pairedDifference: null,
      pairedCiLow: null,
      pairedCiHigh: null,
      inheritedFromVersion: previousVersion,
      noEffectOnPlay: true,
    } as const;
    const existing = current.get(key);
    current.set(
      key,
      existing === undefined
        ? { ...prevRow, ...inherited }
        : {
            ...existing,
            ...inherited,
            games: prevRow.games,
            wins: prevRow.wins,
            unfinished: prevRow.unfinished,
            ciLow: prevRow.ciLow,
            ciHigh: prevRow.ciHigh,
            avgTurns: prevRow.avgTurns,
            avgPoints: prevRow.avgPoints,
            avgBotPoints: prevRow.avgBotPoints,
            botDecks: prevRow.botDecks,
            deckResults: prevRow.deckResults,
            pairs: prevRow.pairs,
            roundId: prevRow.roundId,
            measuredAt: prevRow.measuredAt,
            rulerBots: prevRow.rulerBots,
            rulerDecks: prevRow.rulerDecks,
            rulerSeeds: prevRow.rulerSeeds,
          },
    );
  }
}

function buildRulers(rows: readonly PersonaMeasurementRound[]): PersonaRulerVersionSummary[] {
  const grouped = new Map<string, PersonaMeasurementRound[]>();
  for (const row of rows) {
    const list = grouped.get(row.rulerVersion);
    if (list === undefined) grouped.set(row.rulerVersion, [row]);
    else list.push(row);
  }
  const versions = [...grouped.entries()]
    .map(([rulerVersion, list]) => {
      const bots = list.find((row) => Object.keys(row.rulerBots).length > 0)?.rulerBots ?? {};
      const decks = list.find((row) => row.rulerDecks !== null)?.rulerDecks ?? null;
      const seeds = list.find((row) => row.rulerSeeds !== null)?.rulerSeeds ?? null;
      return {
        rulerVersion,
        bots,
        decks,
        seeds,
        firstMeasuredAt: Math.min(...list.map((row) => row.measuredAt)),
        lastMeasuredAt: Math.max(...list.map((row) => row.measuredAt)),
        rounds: [
          ...new Set(list.map((row) => row.roundId).filter((id): id is string => id !== null)),
        ],
      };
    })
    .sort(
      (a, b) =>
        a.firstMeasuredAt - b.firstMeasuredAt || a.rulerVersion.localeCompare(b.rulerVersion),
    );
  return versions.map((current, index) => {
    const previous = index === 0 ? undefined : versions[index - 1]!;
    const changedDecks =
      previous !== undefined &&
      previous.decks !== null &&
      current.decks !== null &&
      previous.decks !== current.decks;
    const changedSeeds =
      previous !== undefined &&
      previous.seeds !== null &&
      current.seeds !== null &&
      previous.seeds !== current.seeds;
    const canCompareBots =
      previous !== undefined &&
      !changedDecks &&
      !changedSeeds &&
      Object.keys(previous.bots).length > 0 &&
      Object.keys(current.bots).length > 0;
    const changedBots = canCompareBots
      ? BOT_LEVELS.filter(
          (level) =>
            previous.bots[level] !== undefined &&
            current.bots[level] !== undefined &&
            previous.bots[level] !== current.bots[level],
        )
      : [];
    return {
      ...current,
      previousRulerVersion: previous?.rulerVersion ?? null,
      comparable: previous !== undefined,
      changedBots,
      changedDecks,
      changedSeeds,
    };
  });
}

function buildGroupRound(
  key: string,
  rows: readonly PersonaMeasurementRound[],
): { botRounds: PersonaEvolutionBotRound[]; groupRound: PersonaEvolutionGroupRound } | null {
  if (rows.length === 0) return null;
  const [player = "", rulerVersion = "", roundIdRaw = "-"] = key.split("|");
  const latest = new Map<string, PersonaMeasurementRound>();
  for (const row of rows) {
    const slot = `${row.personaId}|${row.botLevel}`;
    const kept = latest.get(slot);
    if (
      kept === undefined ||
      row.personaVersion > kept.personaVersion ||
      (row.personaVersion === kept.personaVersion && row.measuredAt > kept.measuredAt)
    ) {
      latest.set(slot, row);
    }
  }
  const selected = [...latest.values()];
  const summaries = summarizeGroup(selected.map(toRulerRow));
  const roundId = roundIdRaw === "-" ? null : roundIdRaw;
  const measuredAt = Math.max(...selected.map((row) => row.measuredAt));
  const pairs = selected.find((row) => row.pairs !== null)?.pairs ?? null;
  const botRounds: PersonaEvolutionBotRound[] = summaries
    .map((summary) => ({
      player: summary.player,
      botLevel: summary.level,
      rulerVersion,
      roundId,
      measuredAt,
      pairs,
      personas: summary.personas,
      games: summary.games,
      wins: summary.wins,
      winRate: summary.winRate,
      deckWinRate: summary.deckWinRate,
      interval: summary.interval,
      margin: summary.margin,
      decksCovered: summary.decks,
      deckResults: summary.deckResults.map((deck) => ({
        deckIndex: deck.deckIndex,
        games: deck.games,
        wins: deck.wins,
        winRate: deck.winRate,
      })),
    }))
    .sort(
      (a, b) =>
        BOT_LEVELS.indexOf(a.botLevel as BotLevel) - BOT_LEVELS.indexOf(b.botLevel as BotLevel),
    );
  if (botRounds.length === 0) return null;
  const games = botRounds.reduce((sum, row) => sum + row.games, 0);
  const wins = botRounds.reduce((sum, row) => sum + row.wins, 0);
  const deckWinRate =
    botRounds.length === 0
      ? 0
      : botRounds.reduce((sum, row) => sum + row.deckWinRate, 0) / botRounds.length;
  return {
    botRounds,
    groupRound: {
      player,
      rulerVersion,
      roundId,
      measuredAt,
      pairs,
      personas: new Set(selected.map((row) => row.personaId)).size,
      bots: botRounds.map((row) => row.botLevel),
      games,
      wins,
      winRate: games === 0 ? 0 : wins / games,
      deckWinRate,
      byBot: botRounds,
    },
  };
}

export async function readPersonaEvolution(
  db: PersonaMeasurementsDb,
  options: PersonaEvolutionReadOptions = {},
): Promise<PersonaEvolution> {
  const allRows = await listPersonaMeasurementRounds(db);
  if (allRows === null) return emptyEvolution(false);
  const rows = allRows.filter(
    (row) =>
      (options.rulerVersion === undefined || row.rulerVersion === options.rulerVersion) &&
      (options.player === undefined || row.player === options.player),
  );
  const [versionRecords, rankedPoints] = await Promise.all([
    listAllPersonaVersions(db),
    listPersonaRankedPoints(db),
  ]);
  const versionsByPersona = new Map<string, Map<number, PersonaVersionRecord>>();
  for (const record of versionRecords) {
    let map = versionsByPersona.get(record.personaId);
    if (map === undefined) {
      map = new Map();
      versionsByPersona.set(record.personaId, map);
    }
    map.set(record.version, record);
  }
  const rowsByPersona = new Map<string, PersonaMeasurementRound[]>();
  for (const row of rows) {
    const list = rowsByPersona.get(row.personaId);
    if (list === undefined) rowsByPersona.set(row.personaId, [row]);
    else list.push(row);
  }
  const pointsByPersona = new Map<string, PersonaRankedPoint[]>();
  for (const point of rankedPoints) {
    const list = pointsByPersona.get(point.personaId);
    if (list === undefined) pointsByPersona.set(point.personaId, [point]);
    else list.push(point);
  }
  const personaIds = [...new Set([...rowsByPersona.keys(), ...pointsByPersona.keys()])].sort(
    (a, b) => {
      const indexA = PERSONAS.findIndex((persona) => persona.id === a);
      const indexB = PERSONAS.findIndex((persona) => persona.id === b);
      return (
        (indexA < 0 ? PERSONAS.length : indexA) - (indexB < 0 ? PERSONAS.length : indexB) ||
        a.localeCompare(b)
      );
    },
  );

  const personas: PersonaEvolutionPersona[] = [];
  const allEffectiveRows: PersonaMeasurementRound[] = [];
  for (const personaId of personaIds) {
    const catalog = findPersona(personaId);
    const catalogDeckId = catalog === undefined ? undefined : catalogVersion(catalog).deckId;
    const personaRows = rowsByPersona.get(personaId) ?? [];
    const recordMap = versionsByPersona.get(personaId) ?? new Map<number, PersonaVersionRecord>();
    const rowsByVersion = new Map<number, PersonaMeasurementRound[]>();
    for (const row of personaRows) {
      const list = rowsByVersion.get(row.personaVersion);
      if (list === undefined) rowsByVersion.set(row.personaVersion, [row]);
      else list.push(row);
    }
    const versionNumbers = [...new Set([...recordMap.keys(), ...rowsByVersion.keys()])].sort(
      (a, b) => a - b,
    );
    const effectiveByVersion = new Map<number, Map<string, PersonaMeasurementRound>>();
    for (const version of versionNumbers) {
      const current = new Map<string, PersonaMeasurementRound>();
      for (const row of rowsByVersion.get(version) ?? []) current.set(versionKey(row), row);
      if (version > 0) {
        const record = recordMap.get(version);
        const previousVersion = record?.previousVersion ?? version - 1;
        const previous = effectiveByVersion.get(previousVersion);
        const currentDeck = deckIdOf(
          version,
          record,
          rowsByVersion.get(version) ?? [],
          catalogDeckId,
        );
        const previousDeck = deckIdOf(
          previousVersion,
          recordMap.get(previousVersion),
          [...(previous?.values() ?? [])],
          catalogDeckId,
        );
        inheritVersionRows(version, current, previous, previousVersion, currentDeck, previousDeck);
      }
      effectiveByVersion.set(version, current);
      for (const row of current.values()) allEffectiveRows.push(row);
    }
    const versions: PersonaEvolutionVersion[] = versionNumbers.map((version) => {
      const record = recordMap.get(version);
      const map = effectiveByVersion.get(version) ?? new Map();
      const versionRows = [...map.values()].sort(
        (a, b) =>
          a.player.localeCompare(b.player) ||
          BOT_LEVELS.indexOf(a.botLevel as BotLevel) - BOT_LEVELS.indexOf(b.botLevel as BotLevel) ||
          a.rulerVersion.localeCompare(b.rulerVersion) ||
          (a.pairs ?? 0) - (b.pairs ?? 0),
      );
      const deckId =
        record?.deckId ?? versionRows[0]?.deckId ?? (version === 0 ? (catalogDeckId ?? "") : "");
      return {
        version,
        deckId,
        weights: record?.weights ?? null,
        reason: record?.reason ?? null,
        previousVersion:
          record === undefined ? (version === 0 ? null : version - 1) : record.previousVersion,
        createdAt: record?.createdAt ?? null,
        measurements: versionRows.map(measurementView),
      };
    });
    const points = [...(pointsByPersona.get(personaId) ?? [])].sort(
      (a, b) => a.at - b.at || a.matchId.localeCompare(b.matchId),
    );
    const deckId = versions.at(-1)?.deckId ?? catalogDeckId ?? personaRows[0]?.deckId ?? "";
    personas.push({
      personaId,
      nick: catalog?.nick ?? personaId,
      styleId: catalog?.styleId ?? null,
      deckId,
      versions,
      points,
    });
  }

  const roundGroups = new Map<string, PersonaMeasurementRound[]>();
  for (const row of allEffectiveRows) {
    const key = roundKey(row);
    const list = roundGroups.get(key);
    if (list === undefined) roundGroups.set(key, [row]);
    else list.push(row);
  }
  const bots: PersonaEvolutionBotRound[] = [];
  const group: PersonaEvolutionGroupRound[] = [];
  for (const [key, list] of roundGroups) {
    const built = buildGroupRound(key, list);
    if (built === null) continue;
    bots.push(...built.botRounds);
    group.push(built.groupRound);
  }
  bots.sort(
    (a, b) =>
      a.measuredAt - b.measuredAt ||
      a.rulerVersion.localeCompare(b.rulerVersion) ||
      a.player.localeCompare(b.player) ||
      BOT_LEVELS.indexOf(a.botLevel as BotLevel) - BOT_LEVELS.indexOf(b.botLevel as BotLevel),
  );
  group.sort(
    (a, b) =>
      a.measuredAt - b.measuredAt ||
      a.rulerVersion.localeCompare(b.rulerVersion) ||
      a.player.localeCompare(b.player),
  );
  return {
    available: true,
    rulers: buildRulers(rows),
    personas,
    bots,
    group,
    rankedPoints: [...pointsByPersona.entries()]
      .filter(([, points]) => points.length > 0)
      .map(([personaId, points]) => ({
        personaId,
        points: [...points].sort((a, b) => a.at - b.at || a.matchId.localeCompare(b.matchId)),
      })),
  };
}
