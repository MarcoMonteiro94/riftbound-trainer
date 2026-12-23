/**
 * #1393: dados da evolução das personas que a régua (#1365) ainda não guardava.
 * Média do grupo com peso igual por deck (cache da primeira medição), diferença
 * pareada comparável, herança só de pesos na heurística, impressão por bot e
 * id determinístico da rodada.
 */
import { describe, expect, it } from "vitest";
import { createBot } from "@/lib/sim/ai";
import { wilsonInterval } from "@/server/online/personas/learning";
import { catalogVersion, findPersona, nextVersion, usableVersion } from "@/server/online/personas";
import {
  comparablePairedDifference,
  measurementRoundId,
  RULER_DECKS,
  RULER_SEED,
  rulerBattery,
  rulerFingerprints,
  rulerGameKey,
  summarizeGroup,
  summarizeRuler,
  type RulerBotFactory,
  type RulerGameSpec,
  type RulerPlayed,
  type RulerRow,
} from "@/server/online/personas/ruler";
import {
  RULER_FIRST_MEASUREMENT_FIXTURE,
  RULER_FIRST_MEASUREMENT_GAMES,
} from "./fixtures/persona-ruler-1365-heur";
import {
  fileRulerCache,
  measurementsOf,
  parsePersonaMeasureArgs,
  runPersonaMeasure,
  type PersonaMeasureOptions,
} from "../../../tools/persona-measure";

const persona = findPersona("kuroz7")!;
const version0 = catalogVersion(persona);
const version1 = usableVersion(
  persona,
  nextVersion(
    persona,
    version0,
    {
      weights: { ...version0.weights, point: version0.weights.point + 0.5 },
      reason: "learning: point",
    },
    1,
  ),
);
const version2 = usableVersion(
  persona,
  nextVersion(persona, version1, { deckId: "reksai-void-burrower", reason: "deck change" }, 2),
);

/** Motor falso, determinístico pela chave. */
const fake = (spec: RulerGameSpec) => {
  const n = [...rulerGameKey(spec)].reduce((sum, c) => sum + c.charCodeAt(0), 0);
  return { won: n % 2 === 0, turns: 8 + (n % 5), points: n % 9, botPoints: n % 7, error: null };
};

const optionsFor = (personaId: string, ...extra: string[]): PersonaMeasureOptions =>
  parsePersonaMeasureArgs([
    "--",
    `--personas=${personaId}`,
    "--levels=facil",
    "--pairs=1",
    ...extra,
  ]);

function run(
  options: PersonaMeasureOptions,
  current: typeof version0,
  previous: typeof version0 | null,
  play = fake,
) {
  return runPersonaMeasure(options, {
    cache: fileRulerCache(undefined, 0),
    versionOf: async () => current,
    previousVersionOf: async () => previous,
    rulerVersion: "r1-test",
    shouldStop: () => false,
    play: (spec) => {
      playedSpecs.push(spec);
      return play(spec);
    },
  });
}

let playedSpecs: RulerGameSpec[] = [];

describe("#1393 média do grupo por deck", () => {
  it("pesa cada deck do bot igual, não cada partida", () => {
    const base = summarizeRuler(
      rulerBattery(
        { persona, version: catalogVersion(persona), player: "heuristic" },
        { rulerVersion: "r1-test", pairs: 1, levels: ["facil"] },
      ).map((spec) => ({
        spec,
        result: { won: spec.deckIndex === 0, turns: 10, points: 8, botPoints: 4, error: null },
      })),
    )[0]!;
    const skewed: RulerRow = {
      ...base,
      games: 101,
      wins: 100,
      winRate: 100 / 101,
      deckResults: [
        { deckIndex: 0, games: 100, wins: 100 },
        { deckIndex: 1, games: 1, wins: 0 },
      ],
    };
    const [group] = summarizeGroup([skewed]);
    expect(group!.deckWinRate).toBeCloseTo(0.5);
    expect(group!.winRate).toBeCloseTo(100 / 101);
  });

  it("reproduz 65/51/52/50 com a fixture das 509 partidas da primeira medição", () => {
    const byPersonaLevel = new Map<
      string,
      {
        personaId: string;
        level: RulerRow["level"];
        deckResults: RulerRow["deckResults"][number][];
      }
    >();
    for (const [personaId, level, deckIndex, games, wins] of RULER_FIRST_MEASUREMENT_FIXTURE) {
      const key = `${personaId}|${level}`;
      const entry = byPersonaLevel.get(key) ?? {
        personaId,
        level: level as RulerRow["level"],
        deckResults: [],
      };
      entry.deckResults.push({ deckIndex, games, wins });
      byPersonaLevel.set(key, entry);
    }
    const rows: RulerRow[] = [...byPersonaLevel.values()].map(
      ({ personaId, level, deckResults }) => {
        const games = deckResults.reduce((sum, deck) => sum + deck.games, 0);
        const wins = deckResults.reduce((sum, deck) => sum + deck.wins, 0);
        return {
          rulerVersion: "r1-92db4d7efe506807",
          personaId,
          personaVersion: 0,
          deckId: "",
          player: "heuristic",
          level,
          games,
          wins,
          unfinished: 0,
          botDecks: deckResults.map((deck) => deck.deckIndex),
          deckResults,
          winRate: wins / games,
          interval: wilsonInterval(wins, games),
          avgTurns: 0,
          avgPoints: 0,
          avgBotPoints: 0,
          paired: null,
          inheritedFromVersion: null,
          noEffectOnPlay: false,
        };
      },
    );
    const group = summarizeGroup(rows);
    expect(group.reduce((sum, row) => sum + row.games, 0)).toBe(RULER_FIRST_MEASUREMENT_GAMES);
    const rounded = ["facil", "normal", "dificil", "mestre"].map((level) =>
      Math.round(group.find((row) => row.level === level)!.deckWinRate * 100),
    );
    expect(rounded).toEqual([65, 51, 52, 50]);
  });
});

describe("#1393 diferença pareada", () => {
  const specs = rulerBattery(
    { persona, version: version0, player: "heuristic" },
    { rulerVersion: "r1-test", pairs: 1, levels: ["facil"] },
  );
  const played = (version = version0, won = fake): RulerPlayed[] =>
    specs.map((spec) => ({ spec: { ...spec, version }, result: won(spec) }));

  it("só compara a mesma régua, os mesmos pares e o mesmo jogador", () => {
    const a = played();
    const b = played(version1);
    expect(comparablePairedDifference(a, b)).not.toBeNull();
    const otherRuler = a.map((game) => ({
      ...game,
      spec: { ...game.spec, rulerVersion: "r1-other" },
    }));
    expect(comparablePairedDifference(a, otherRuler)).toBeNull();
    const otherPlayer = a.map((game) => ({
      ...game,
      spec: { ...game.spec, player: "planner" as const },
    }));
    expect(comparablePairedDifference(a, otherPlayer)).toBeNull();
    const otherPairs = a.map((game) => ({
      ...game,
      spec: { ...game.spec, pair: 1 },
    }));
    expect(comparablePairedDifference(a, otherPairs)).toBeNull();
    expect(comparablePairedDifference([], b)).toBeNull();
  });

  it("sem versão anterior comparável fica vazia (null), nunca zero", () => {
    playedSpecs = [];
    const first = run(optionsFor("kuroz7"), version0, null);
    return first.then((report) => {
      expect(report.rows[0]!.paired).toBeNull();
      expect(report.rows[0]!.inheritedFromVersion).toBeNull();
    });
  });
});

describe("#1393 versões e herança", () => {
  it("versão só com pesos novos na heurística herda a anterior e fica sem efeito no jogo", async () => {
    playedSpecs = [];
    const before = await run(optionsFor("kuroz7"), version0, null);
    playedSpecs = [];
    const report = await run(optionsFor("kuroz7"), version1, version0);
    expect(report.rows[0]).toMatchObject({
      personaVersion: 1,
      inheritedFromVersion: 0,
      noEffectOnPlay: true,
      paired: null,
      games: before.rows[0]!.games,
      wins: before.rows[0]!.wins,
    });
    // Só as partidas da versão anterior foram jogadas; a versão herdada não.
    expect(playedSpecs).toHaveLength(16);
    expect(playedSpecs.every((spec) => spec.version.version === 0)).toBe(true);
    expect(measurementsOf(report)[0]).toMatchObject({
      personaVersion: 1,
      inheritedFromVersion: 0,
      noEffectOnPlay: true,
      pairedVersion: null,
    });
  });

  it("com troca de deck não herda e guarda a diferença pareada contra a versão anterior", async () => {
    playedSpecs = [];
    const report = await run(optionsFor("kuroz7"), version2, version1);
    const row = report.rows[0]!;
    expect(row.deckId).toBe("reksai-void-burrower");
    expect(row.inheritedFromVersion).toBeNull();
    expect(row.noEffectOnPlay).toBe(false);
    expect(row.paired).not.toBeNull();
    expect(row.paired).toMatchObject({ version: 1, games: 16 });
    expect(playedSpecs.length).toBe(32);
    expect(measurementsOf(report)[0]).toMatchObject({
      pairedVersion: 1,
      pairedGames: 16,
      inheritedFromVersion: null,
      noEffectOnPlay: false,
    });
  });

  it("no planejador, pesos novos contam e não herdam", async () => {
    playedSpecs = [];
    const report = await run(
      parsePersonaMeasureArgs([
        "--",
        "--personas=kuroz7",
        "--levels=facil",
        "--pairs=1",
        "--player=planner",
      ]),
      version1,
      version0,
    );
    const row = report.rows[0]!;
    expect(row.inheritedFromVersion).toBeNull();
    expect(row.noEffectOnPlay).toBe(false);
    expect(row.paired).not.toBeNull();
    expect(row.paired!.version).toBe(0);
  });
});

describe("#1393 rodada e impressão por bot", () => {
  it("o id da rodada é determinístico e muda com o recorte", () => {
    const base = {
      rulerVersion: "r1-test",
      seed: RULER_SEED,
      pairs: 1,
      player: "heuristic" as const,
      levels: ["facil" as const],
      personas: [
        { personaId: "kuroz7", version: 0 },
        { personaId: "VoidMuncher", version: 0 },
      ],
    };
    expect(measurementRoundId(base)).toBe(measurementRoundId({ ...base }));
    expect(measurementRoundId({ ...base, pairs: 2 })).not.toBe(measurementRoundId(base));
    expect(measurementRoundId({ ...base, player: "planner" })).not.toBe(measurementRoundId(base));
    expect(measurementRoundId({ ...base, levels: ["normal"] })).not.toBe(measurementRoundId(base));
    expect(
      measurementRoundId({
        ...base,
        personas: [
          { personaId: "kuroz7", version: 1 },
          { personaId: "VoidMuncher", version: 0 },
        ],
      }),
    ).not.toBe(measurementRoundId(base));
    expect(measurementRoundId({ ...base, personas: [...base.personas].reverse() })).toBe(
      measurementRoundId(base),
    );
  });

  it("guarda uma impressão por bot; um bot mudando só altera a dele", () => {
    const base = rulerFingerprints({ probes: 1, probeSteps: 15 });
    const changed: RulerBotFactory = (level, seed, options) => {
      const bot = createBot(level, seed, options);
      if (level !== "facil") return bot;
      return {
        name: bot.name,
        choose: (input) =>
          input.legal.filter((intent) => intent.type !== "concede").at(-1) ?? bot.choose(input),
      };
    };
    const other = rulerFingerprints({ probes: 1, probeSteps: 15, botFactory: changed });
    expect(other.version).not.toBe(base.version);
    expect(other.bots.facil).not.toBe(base.bots.facil);
    expect(other.bots.normal).toBe(base.bots.normal);
    expect(other.bots.dificil).toBe(base.bots.dificil);
    expect(other.bots.mestre).toBe(base.bots.mestre);
    expect(other.decks).toBe(base.decks);
    expect(other.seeds).toBe(base.seeds);
    const seed = rulerFingerprints({ probes: 1, probeSteps: 15, seed: 1 });
    expect(seed.seeds).not.toBe(base.seeds);
    expect(seed.decks).toBe(base.decks);
  }, 120_000);

  it("rodada incompleta (menos de 8 decks) não vira medição", async () => {
    const report = await run(optionsFor("kuroz7"), version0, null);
    const row = report.rows[0]!;
    expect(measurementsOf(report)).toHaveLength(1);
    const cut = {
      ...row,
      botDecks: row.botDecks.slice(0, 7),
      deckResults: row.deckResults.slice(0, 7),
    };
    expect(measurementsOf({ ...report, rows: [cut] })).toHaveLength(0);
    expect(row.deckResults).toHaveLength(RULER_DECKS.length);
  });
});
