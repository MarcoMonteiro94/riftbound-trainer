/**
 * #1393 no Postgres: migration 0020 (colunas novas da persona_measurements),
 * gravação/leitura com diferença pareada e id da rodada, herança de versão só
 * de pesos na heurística, qual bot mudou pela régua, pontos Ranked por data
 * (1000 partidas, uma consulta) e o comportamento sem a 0019 ou a 0020.
 */
import { randomUUID } from "node:crypto";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  hasPersonaMeasurementRounds,
  hasPersonaMeasurements,
  listPersonaMeasurementRounds,
  savePersonaMeasurements,
  type PersonaMeasurementInput,
} from "@/lib/db/persona-measurements";
import { appendPersonaVersion } from "@/lib/db/persona-versions";
import {
  catalogVersion,
  findPersona,
  nextVersion,
  rollbackVersion,
  usableVersion,
} from "@/server/online/personas";
import { readPersonaEvolution } from "@/server/online/personas/evolution";
import { RULER_DECKS } from "@/server/online/personas/ruler";
import {
  fileRulerCache,
  measurementsOf,
  parsePersonaMeasureArgs,
  runPersonaMeasure,
} from "../../tools/persona-measure";
import { createTestDatabase, requireDatabaseUrl, type TestDatabase } from "./support/test-database";

const url = requireDatabaseUrl();
const MIGRATIONS = path.resolve(__dirname, "../../supabase/migrations");
let testDb: TestDatabase;
let pre0020Db: TestDatabase;
let pre0019Db: TestDatabase;
let pre0020Migrations = "";
let pre0019Migrations = "";

function withoutMigrations(prefix: string, fromIdx: number): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  cpSync(MIGRATIONS, dir, { recursive: true });
  const journalPath = path.join(dir, "meta", "_journal.json");
  const journal = JSON.parse(readFileSync(journalPath, "utf8")) as {
    entries: { idx: number; tag: string }[];
  };
  const dropped = journal.entries.filter((entry) => entry.idx >= fromIdx);
  journal.entries = journal.entries.filter((entry) => entry.idx < fromIdx);
  writeFileSync(journalPath, JSON.stringify(journal));
  for (const entry of dropped) rmSync(path.join(dir, `${entry.tag}.sql`));
  return dir;
}

const baseRow = (
  personaId: string,
  version: number,
  overrides: Partial<PersonaMeasurementInput> = {},
) => {
  const deckResults = Array.from({ length: RULER_DECKS.length }, (_, deckIndex) => ({
    deckIndex,
    games: 2,
    wins: deckIndex % 2 === 0 ? 2 : 0,
  }));
  return {
    rulerVersion: "r1-evolution",
    personaId,
    personaVersion: version,
    player: "heuristic",
    botLevel: "facil",
    deckId: findPersona(personaId)!.tournamentDeckId,
    games: 16,
    wins: 8,
    unfinished: 0,
    ciLow: 0.3,
    ciHigh: 0.9,
    avgTurns: 12.5,
    avgPoints: 7,
    avgBotPoints: 5,
    roundId: "m-round-1",
    pairs: 1,
    botDecks: deckResults.map((deck) => deck.deckIndex),
    deckResults,
    pairedVersion: null,
    pairedGames: null,
    pairedDifference: null,
    pairedCiLow: null,
    pairedCiHigh: null,
    inheritedFromVersion: null,
    noEffectOnPlay: false,
    rulerBots: { facil: "b-1", normal: "b-1", dificil: "b-1", mestre: "b-1" },
    rulerDecks: "d-1",
    rulerSeeds: "s-1",
    ...overrides,
  } satisfies PersonaMeasurementInput;
};

beforeAll(async () => {
  testDb = await createTestDatabase("rb_persona_evolution", { url });
  pre0020Migrations = withoutMigrations("rb-migrations-1393-pre0020-", 20);
  pre0020Db = await createTestDatabase("rb_persona_evolution_pre0020", {
    url,
    migrationsFolder: pre0020Migrations,
  });
  pre0019Migrations = withoutMigrations("rb-migrations-1393-pre0019-", 19);
  pre0019Db = await createTestDatabase("rb_persona_evolution_pre0019", {
    url,
    migrationsFolder: pre0019Migrations,
  });
});

afterAll(async () => {
  await testDb?.drop();
  await pre0020Db?.drop();
  await pre0019Db?.drop();
  if (pre0020Migrations !== "") rmSync(pre0020Migrations, { recursive: true, force: true });
  if (pre0019Migrations !== "") rmSync(pre0019Migrations, { recursive: true, force: true });
});

describe("#1393 persona_measurements 0020", () => {
  it("grava e lê de volta os campos novos, inclusive a diferença pareada", async () => {
    const catalogPersona = findPersona("kuroz7")!;
    const v0 = catalogVersion(catalogPersona);
    const record1 = nextVersion(
      catalogPersona,
      v0,
      { deckId: "reksai-void-burrower", reason: "deck change" },
      1_800_000_000_000,
    );
    expect(await appendPersonaVersion(testDb.db, record1)).toBe(true);
    const row0 = baseRow("kuroz7", 0, { roundId: "m-round-a" });
    const paired = {
      pairedVersion: 0,
      pairedGames: 16,
      pairedDifference: 0.25,
      pairedCiLow: -0.1,
      pairedCiHigh: 0.6,
    };
    const row1 = baseRow("kuroz7", 1, {
      roundId: "m-round-b",
      deckId: "reksai-void-burrower",
      wins: 12,
      ...paired,
    });
    expect(await savePersonaMeasurements(testDb.db, [row0, row1])).toBe(true);
    const saved = await listPersonaMeasurementRounds(testDb.db);
    const mine = saved!.filter((row) => row.personaId === "kuroz7");
    expect(mine).toHaveLength(2);
    expect(mine[1]).toMatchObject({
      ...row1,
      pairedVersion: 0,
      pairedGames: 16,
      pairedDifference: 0.25,
      pairedCiLow: -0.1,
      pairedCiHigh: 0.6,
      inheritedFromVersion: null,
      noEffectOnPlay: false,
    });
    expect(mine[1]!.deckResults).toEqual(row1.deckResults);
    expect(mine[1]!.botDecks).toEqual(row1.botDecks);

    const evolution = await readPersonaEvolution(testDb.db, { rulerVersion: "r1-evolution" });
    expect(evolution.available).toBe(true);
    const persona = evolution.personas.find((entry) => entry.personaId === "kuroz7")!;
    const version1 = persona.versions.find((entry) => entry.version === 1)!;
    expect(version1.measurements[0]).toMatchObject({
      roundId: "m-round-b",
      decksCovered: 8,
      paired: {
        version: 0,
        games: 16,
        difference: 0.25,
        interval: { low: -0.1, high: 0.6 },
      },
      noEffectOnPlay: false,
    });
    // Média por deck: 4 decks com 100% e 4 com 0% = 50%.
    const bot = evolution.bots.find((entry) => entry.rulerVersion === "r1-evolution")!;
    expect(bot.deckWinRate).toBeCloseTo(0.5);
    expect(bot.decksCovered).toBe(8);
  });

  it("repetir a gravação da mesma rodada não duplica nem troca o id da rodada", async () => {
    const row = baseRow("flickerfox", 0, { roundId: "m-repeat" });
    expect(await savePersonaMeasurements(testDb.db, [row])).toBe(true);
    expect(await savePersonaMeasurements(testDb.db, [{ ...row, roundId: "m-other" }])).toBe(true);
    const [stored] = await testDb.sql<{ count: number; round_id: string }[]>`
      select count(*)::int as count, min(round_id) as round_id
      from persona_measurements
      where persona_id = 'flickerfox' and ruler_version = ${row.rulerVersion}
    `;
    expect(stored).toMatchObject({ count: 1, round_id: "m-repeat" });
  });

  it("fica só para o servidor: RLS ligada, sem policies e sem grants públicos", async () => {
    const [table] = await testDb.sql<{ rls: boolean }[]>`
      select relrowsecurity as rls from pg_class where relname = 'persona_measurements'
    `;
    expect(table?.rls).toBe(true);
    const policies = await testDb.sql`
      select 1 from pg_policies where tablename = 'persona_measurements'
    `;
    expect(policies).toHaveLength(0);
    const grants = await testDb.sql`
      select grantee from information_schema.role_table_grants
      where table_name = 'persona_measurements' and grantee in ('anon', 'authenticated')
    `;
    expect(grants).toHaveLength(0);
    const columns = await testDb.sql<{ column_name: string }[]>`
      select column_name from information_schema.columns
      where table_name = 'persona_measurements'
        and column_name in ('round_id', 'deck_results', 'paired_difference', 'ruler_bots')
    `;
    expect(columns).toHaveLength(4);
  });

  it("sem a 0020 (ou sem a 0019) nada quebra e a leitura devolve vazio", async () => {
    expect(await hasPersonaMeasurements(pre0020Db.db)).toBe(true);
    expect(await hasPersonaMeasurementRounds(pre0020Db.db)).toBe(false);
    expect(await listPersonaMeasurementRounds(pre0020Db.db)).toBeNull();
    expect(await savePersonaMeasurements(pre0020Db.db, [baseRow("kuroz7", 0)])).toBe(false);
    expect(await readPersonaEvolution(pre0020Db.db)).toEqual({
      available: false,
      rulers: [],
      personas: [],
      bots: [],
      group: [],
      rankedPoints: [],
    });
    expect(await hasPersonaMeasurements(pre0019Db.db)).toBe(false);
    expect(await hasPersonaMeasurementRounds(pre0019Db.db)).toBe(false);
    expect(await readPersonaEvolution(pre0019Db.db)).toMatchObject({
      available: false,
      rulers: [],
      personas: [],
      bots: [],
      group: [],
      rankedPoints: [],
    });
  });
});

describe("#1393 leitura da evolução", () => {
  it("versão só com pesos novos na heurística herda a anterior; troca de deck não herda", async () => {
    const persona = findPersona("TempoBlade")!;
    const v0 = catalogVersion(persona);
    const record1 = nextVersion(
      persona,
      v0,
      { weights: { ...v0.weights, point: v0.weights.point + 0.5 }, reason: "learning: point" },
      1_800_000_000_000,
    );
    const record2 = nextVersion(
      persona,
      usableVersion(persona, record1),
      { deckId: "kennen-heart-of-the-tempest", reason: "deck change" },
      1_800_000_100_000,
    );
    expect(await appendPersonaVersion(testDb.db, record1)).toBe(true);
    expect(await appendPersonaVersion(testDb.db, record2)).toBe(true);
    const rulerVersion = "r1-inherit";
    const row0 = baseRow("TempoBlade", 0, { rulerVersion, roundId: "m-inherit-a", wins: 8 });
    const row1 = baseRow("TempoBlade", 1, { rulerVersion, roundId: "m-inherit-a", wins: 0 });
    const row2 = baseRow("TempoBlade", 2, {
      rulerVersion,
      roundId: "m-inherit-b",
      deckId: "kennen-heart-of-the-tempest",
      wins: 6,
      pairedVersion: 1,
      pairedGames: 16,
      pairedDifference: 0.1,
      pairedCiLow: -0.2,
      pairedCiHigh: 0.4,
    });
    expect(await savePersonaMeasurements(testDb.db, [row0, row1, row2])).toBe(true);

    const evolution = await readPersonaEvolution(testDb.db, { rulerVersion });
    const series = evolution.personas.find((entry) => entry.personaId === "TempoBlade")!;
    const v1 = series.versions.find((entry) => entry.version === 1)!;
    const v2 = series.versions.find((entry) => entry.version === 2)!;
    expect(v1.measurements).toHaveLength(1);
    // Herda os números da versão 0 (8 vitórias), não os gravados na v1 (0).
    expect(v1.measurements[0]).toMatchObject({
      wins: 8,
      inheritedFromVersion: 0,
      noEffectOnPlay: true,
      paired: null,
    });
    expect(v2.measurements[0]).toMatchObject({
      deckId: "kennen-heart-of-the-tempest",
      wins: 6,
      inheritedFromVersion: null,
      noEffectOnPlay: false,
      paired: { version: 1, games: 16, difference: 0.1 },
    });
  });

  it("diz qual bot mudou; decks ou seeds mudando aparecem como tal", async () => {
    const personaId = "SilverParry";
    const baseBots = { facil: "b-1", normal: "b-1", dificil: "b-1", mestre: "b-1" };
    const cases = [
      {
        rulerVersion: "r1-ruler-a",
        bots: baseBots,
        decks: "d-1",
        seeds: "s-1",
        at: 946_684_800_000,
      },
      {
        rulerVersion: "r1-ruler-b",
        bots: { ...baseBots, mestre: "b-2" },
        decks: "d-1",
        seeds: "s-1",
        at: 946_684_860_000,
      },
      {
        rulerVersion: "r1-ruler-c",
        bots: { ...baseBots, mestre: "b-3" },
        decks: "d-2",
        seeds: "s-1",
        at: 946_684_920_000,
      },
      {
        rulerVersion: "r1-ruler-d",
        bots: { ...baseBots, mestre: "b-4" },
        decks: "d-2",
        seeds: "s-2",
        at: 946_684_980_000,
      },
    ];
    for (const entry of cases) {
      expect(
        await savePersonaMeasurements(testDb.db, [
          baseRow(personaId, 0, {
            rulerVersion: entry.rulerVersion,
            roundId: `m-${entry.rulerVersion}`,
            rulerBots: entry.bots,
            rulerDecks: entry.decks,
            rulerSeeds: entry.seeds,
            measuredAt: entry.at,
          }),
        ]),
      ).toBe(true);
    }
    const evolution = await readPersonaEvolution(testDb.db);
    const rulers = evolution.rulers.filter((entry) => entry.rulerVersion.startsWith("r1-ruler-"));
    expect(rulers.map((entry) => entry.rulerVersion)).toEqual([
      "r1-ruler-a",
      "r1-ruler-b",
      "r1-ruler-c",
      "r1-ruler-d",
    ]);
    expect(rulers[0]).toMatchObject({
      previousRulerVersion: null,
      changedBots: [],
      changedDecks: false,
      changedSeeds: false,
    });
    expect(rulers[1]).toMatchObject({
      previousRulerVersion: "r1-ruler-a",
      changedBots: ["mestre"],
      changedDecks: false,
      changedSeeds: false,
    });
    expect(rulers[2]).toMatchObject({
      previousRulerVersion: "r1-ruler-b",
      changedBots: [],
      changedDecks: true,
      changedSeeds: false,
    });
    expect(rulers[3]).toMatchObject({
      previousRulerVersion: "r1-ruler-c",
      changedBots: [],
      changedDecks: false,
      changedSeeds: true,
    });
  });

  it("rodada nova com versão nova cria ponto novo; linha herdada não cria rodada", async () => {
    const rune = findPersona("RuneRush99")!;
    const rulerVersion = "r1-round-path";
    const fakePlay = (spec: { readonly version: { readonly version: number } }) => ({
      won: spec.version.version > 0,
      turns: 10,
      points: spec.version.version > 0 ? 8 : 4,
      botPoints: spec.version.version > 0 ? 4 : 8,
      error: null,
    });
    const round1 = await runPersonaMeasure(
      parsePersonaMeasureArgs([
        "--",
        "--personas=RuneRush99,BrassBrawler",
        "--levels=facil",
        "--pairs=1",
      ]),
      {
        cache: fileRulerCache(undefined, 0),
        versionOf: async (p) => catalogVersion(p),
        rulerVersion,
        shouldStop: () => false,
        play: fakePlay,
      },
    );
    const rows1 = measurementsOf(round1);
    expect(rows1).toHaveLength(2);
    expect(await savePersonaMeasurements(testDb.db, rows1)).toBe(true);

    await new Promise((resolve) => setTimeout(resolve, 10));
    const record1 = nextVersion(
      rune,
      catalogVersion(rune),
      { deckId: "reksai-void-burrower", reason: "deck change" },
      1_800_000_000_000,
    );
    expect(await appendPersonaVersion(testDb.db, record1)).toBe(true);
    const version1 = usableVersion(rune, record1);
    const round2 = await runPersonaMeasure(
      parsePersonaMeasureArgs(["--", "--personas=RuneRush99", "--levels=facil", "--pairs=1"]),
      {
        cache: fileRulerCache(undefined, 0),
        versionOf: async (p) => (p.id === "RuneRush99" ? version1 : catalogVersion(p)),
        previousVersionOf: async (p, current) =>
          p.id === "RuneRush99" && current.version === 1 ? catalogVersion(p) : null,
        rulerVersion,
        shouldStop: () => false,
        play: fakePlay,
      },
    );
    const rows2 = measurementsOf(round2);
    expect(rows2).toHaveLength(1);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(await savePersonaMeasurements(testDb.db, rows2)).toBe(true);

    let evolution = await readPersonaEvolution(testDb.db, { rulerVersion });
    let points = evolution.group.filter(
      (entry) => entry.rulerVersion === rulerVersion && entry.player === "heuristic",
    );
    expect(points).toHaveLength(2);
    expect(points[0]).toMatchObject({ personas: 2, measuredPersonas: 2, winRate: 0 });
    expect(points[1]).toMatchObject({ personas: 2, measuredPersonas: 1, winRate: 0.5 });
    expect(points[0]!.roundId).not.toBe(points[1]!.roundId);

    await new Promise((resolve) => setTimeout(resolve, 10));
    const record2 = nextVersion(
      rune,
      version1,
      { weights: { ...version1.weights, point: version1.weights.point + 0.2 }, reason: "learning" },
      1_800_000_100_000,
    );
    expect(await appendPersonaVersion(testDb.db, record2)).toBe(true);
    const version2 = usableVersion(rune, record2);
    const round3 = await runPersonaMeasure(
      parsePersonaMeasureArgs(["--", "--personas=RuneRush99", "--levels=facil", "--pairs=1"]),
      {
        cache: fileRulerCache(undefined, 0),
        versionOf: async (p) => (p.id === "RuneRush99" ? version2 : catalogVersion(p)),
        previousVersionOf: async (p, current) =>
          p.id === "RuneRush99" && current.version === 2 ? version1 : null,
        rulerVersion,
        shouldStop: () => false,
        play: fakePlay,
      },
    );
    const rows3 = measurementsOf(round3);
    expect(rows3[0]).toMatchObject({ inheritedFromVersion: 1, noEffectOnPlay: true });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(await savePersonaMeasurements(testDb.db, rows3)).toBe(true);

    evolution = await readPersonaEvolution(testDb.db, { rulerVersion });
    points = evolution.group.filter(
      (entry) => entry.rulerVersion === rulerVersion && entry.player === "heuristic",
    );
    expect(points).toHaveLength(2);
    expect(points[1]).toMatchObject({ personas: 2, measuredPersonas: 1, winRate: 0.5 });
  });

  it("volta para a versão anterior não muda o ponto antigo da curva do grupo", async () => {
    const a = findPersona("BladeCadence")!;
    const b = findPersona("MoonlitTilt")!;
    const rulerVersion = "r1-rollback";
    const originalDeck = new Map<string, string>([
      [a.id, catalogVersion(a).deckId],
      [b.id, catalogVersion(b).deckId],
    ]);
    const fakePlay = (spec: {
      readonly persona: { readonly id: string };
      readonly version: { readonly deckId: string };
    }) => ({
      won: spec.version.deckId !== originalDeck.get(spec.persona.id),
      turns: 10,
      points: spec.version.deckId !== originalDeck.get(spec.persona.id) ? 8 : 4,
      botPoints: spec.version.deckId !== originalDeck.get(spec.persona.id) ? 4 : 8,
      error: null,
    });
    const saveAt = async (report: Awaited<ReturnType<typeof runPersonaMeasure>>, iso: string) => {
      const rows = measurementsOf(report).map((row) => ({
        ...row,
        measuredAt: Date.parse(iso),
      }));
      expect(await savePersonaMeasurements(testDb.db, rows)).toBe(true);
    };
    const round1 = await runPersonaMeasure(
      parsePersonaMeasureArgs([
        "--",
        "--personas=BladeCadence,MoonlitTilt",
        "--levels=facil",
        "--pairs=1",
      ]),
      {
        cache: fileRulerCache(undefined, 0),
        versionOf: async (p) => catalogVersion(p),
        rulerVersion,
        shouldStop: () => false,
        play: fakePlay,
      },
    );
    await saveAt(round1, "2032-12-01T12:00:00.000Z");

    const record1 = nextVersion(
      a,
      catalogVersion(a),
      { deckId: "reksai-void-burrower", reason: "deck change" },
      Date.parse("2032-12-09T12:00:00.000Z"),
    );
    expect(await appendPersonaVersion(testDb.db, record1)).toBe(true);
    const version1 = usableVersion(a, record1);
    const round2 = await runPersonaMeasure(
      parsePersonaMeasureArgs(["--", "--personas=BladeCadence", "--levels=facil", "--pairs=1"]),
      {
        cache: fileRulerCache(undefined, 0),
        versionOf: async (p) => (p.id === a.id ? version1 : catalogVersion(p)),
        previousVersionOf: async (p, current) =>
          p.id === a.id && current.version === 1 ? catalogVersion(p) : null,
        rulerVersion,
        shouldStop: () => false,
        play: fakePlay,
      },
    );
    await saveAt(round2, "2032-12-10T12:00:00.000Z");

    const record2 = rollbackVersion(a, [record1], Date.parse("2032-12-15T12:00:00.000Z"));
    expect(record2).not.toBeNull();
    expect(await appendPersonaVersion(testDb.db, record2!)).toBe(true);

    const evolution = await readPersonaEvolution(testDb.db, { rulerVersion });
    const points = evolution.group.filter((entry) => entry.rulerVersion === rulerVersion);
    expect(points).toHaveLength(2);
    expect(points[0]).toMatchObject({ personas: 2, measuredPersonas: 2, winRate: 0 });
    expect(points[1]).toMatchObject({ personas: 2, measuredPersonas: 1, winRate: 0.5 });
  });

  it("depois da volta, a próxima rodada aparece com a foto nova (três pontos)", async () => {
    const a = findPersona("dancinblades")!;
    const b = findPersona("Sunspire")!;
    const rulerVersion = "r1-rollback-next";
    const originalDeck = new Map<string, string>([
      [a.id, catalogVersion(a).deckId],
      [b.id, catalogVersion(b).deckId],
    ]);
    const fakePlay = (spec: {
      readonly persona: { readonly id: string };
      readonly version: { readonly deckId: string };
    }) => ({
      won: spec.version.deckId !== originalDeck.get(spec.persona.id),
      turns: 10,
      points: spec.version.deckId !== originalDeck.get(spec.persona.id) ? 8 : 4,
      botPoints: spec.version.deckId !== originalDeck.get(spec.persona.id) ? 4 : 8,
      error: null,
    });
    const saveAt = async (report: Awaited<ReturnType<typeof runPersonaMeasure>>, iso: string) => {
      const rows = measurementsOf(report).map((row) => ({
        ...row,
        measuredAt: Date.parse(iso),
      }));
      expect(await savePersonaMeasurements(testDb.db, rows)).toBe(true);
    };
    const round1 = await runPersonaMeasure(
      parsePersonaMeasureArgs([
        "--",
        "--personas=dancinblades,Sunspire",
        "--levels=facil",
        "--pairs=1",
      ]),
      {
        cache: fileRulerCache(undefined, 0),
        versionOf: async (p) => catalogVersion(p),
        rulerVersion,
        shouldStop: () => false,
        play: fakePlay,
      },
    );
    await saveAt(round1, "2032-12-01T12:00:00.000Z");

    const record1 = nextVersion(
      a,
      catalogVersion(a),
      { deckId: "reksai-void-burrower", reason: "deck change" },
      Date.parse("2032-12-09T12:00:00.000Z"),
    );
    expect(await appendPersonaVersion(testDb.db, record1)).toBe(true);
    const version1 = usableVersion(a, record1);
    const round2 = await runPersonaMeasure(
      parsePersonaMeasureArgs(["--", "--personas=dancinblades", "--levels=facil", "--pairs=1"]),
      {
        cache: fileRulerCache(undefined, 0),
        versionOf: async (p) => (p.id === a.id ? version1 : catalogVersion(p)),
        previousVersionOf: async (p, current) =>
          p.id === a.id && current.version === 1 ? catalogVersion(p) : null,
        rulerVersion,
        shouldStop: () => false,
        play: fakePlay,
      },
    );
    await saveAt(round2, "2032-12-10T12:00:00.000Z");

    const record2 = rollbackVersion(a, [record1], Date.parse("2032-12-15T12:00:00.000Z"));
    expect(record2).not.toBeNull();
    expect(await appendPersonaVersion(testDb.db, record2!)).toBe(true);

    const bRecord = nextVersion(
      b,
      catalogVersion(b),
      { deckId: "nasus-curator-of-the-sands", reason: "deck change" },
      Date.parse("2032-12-19T12:00:00.000Z"),
    );
    expect(await appendPersonaVersion(testDb.db, bRecord)).toBe(true);
    const bVersion = usableVersion(b, bRecord);
    const round3 = await runPersonaMeasure(
      parsePersonaMeasureArgs(["--", "--personas=Sunspire", "--levels=facil", "--pairs=1"]),
      {
        cache: fileRulerCache(undefined, 0),
        versionOf: async (p) => (p.id === b.id ? bVersion : catalogVersion(p)),
        previousVersionOf: async (p, current) =>
          p.id === b.id && current.version === 1 ? catalogVersion(p) : null,
        rulerVersion,
        shouldStop: () => false,
        play: fakePlay,
      },
    );
    await saveAt(round3, "2032-12-20T12:00:00.000Z");

    const evolution = await readPersonaEvolution(testDb.db, { rulerVersion });
    const points = evolution.group.filter((entry) => entry.rulerVersion === rulerVersion);
    expect(points).toHaveLength(3);
    expect(points.map((point) => point.winRate)).toEqual([0, 0.5, 0.5]);
    expect(points[2]).toMatchObject({ personas: 2, measuredPersonas: 1 });
  });

  it("v1 só de pesos gravada sem a linha da v0 continua criando ponto", async () => {
    const a = findPersona("GloomKnight")!;
    const b = findPersona("Zapz1n")!;
    const rulerVersion = "r1-first-v1";
    const record = nextVersion(
      a,
      catalogVersion(a),
      {
        weights: { ...catalogVersion(a).weights, point: catalogVersion(a).weights.point + 0.5 },
        reason: "learning",
      },
      Date.parse("2032-12-01T09:00:00.000Z"),
    );
    expect(await appendPersonaVersion(testDb.db, record)).toBe(true);
    expect(
      await savePersonaMeasurements(testDb.db, [
        baseRow(a.id, 1, {
          rulerVersion,
          roundId: "m-first-v1",
          deckId: record.deckId,
          inheritedFromVersion: 0,
          noEffectOnPlay: true,
          measuredAt: Date.parse("2032-12-01T12:00:00.000Z"),
        }),
        baseRow(b.id, 0, {
          rulerVersion,
          roundId: "m-first-v1",
          measuredAt: Date.parse("2032-12-01T12:00:00.000Z"),
        }),
      ]),
    ).toBe(true);
    const evolution = await readPersonaEvolution(testDb.db, { rulerVersion });
    const points = evolution.group.filter((entry) => entry.rulerVersion === rulerVersion);
    expect(points).toHaveLength(1);
    expect(points[0]).toMatchObject({ personas: 2, measuredPersonas: 2 });
  });

  it("a foto do grupo devolve pairs null quando mistura pares", async () => {
    const rulerVersion = "r1-pairs";
    expect(
      await savePersonaMeasurements(testDb.db, [
        baseRow("kuroz7", 0, {
          rulerVersion,
          roundId: "m-pairs-1",
          pairs: 1,
          measuredAt: 946_685_000_000,
        }),
      ]),
    ).toBe(true);
    expect(
      await savePersonaMeasurements(testDb.db, [
        baseRow("flickerfox", 0, {
          rulerVersion,
          roundId: "m-pairs-2",
          pairs: 2,
          measuredAt: 946_685_060_000,
        }),
      ]),
    ).toBe(true);
    const evolution = await readPersonaEvolution(testDb.db, { rulerVersion });
    const points = evolution.group.filter((entry) => entry.rulerVersion === rulerVersion);
    expect(points).toHaveLength(2);
    expect(points[0]!.pairs).toBe(1);
    expect(points[1]!.pairs).toBeNull();
  });

  it("lê 1.000 partidas Ranked por data, em ordem, sem N+1", async () => {
    const [personaRow] = await testDb.sql<{ ranked_id: string }[]>`
      select ranked_id from personas where id = 'kuroz7'
    `;
    const personaRanked = personaRow!.ranked_id;
    const other = randomUUID();
    await testDb.sql`
      insert into ranked_matches
        (match_id, season, account_p1, account_p2, winner_seat, winner_account_id, reason,
         p1_rating_before, p1_rating_after, p2_rating_before, p2_rating_after, created_at)
      select
        md5('evolution-1393-' || i)::uuid,
        '2032-12',
        ${personaRanked}::uuid,
        ${other}::uuid,
        case when i % 2 = 0 then 'p1' else 'p2' end,
        case when i % 2 = 0 then ${personaRanked}::uuid else ${other}::uuid end,
        'victory',
        1500 + i,
        1500 + i + case when i % 2 = 0 then 16 else -16 end,
        1600 + i,
        1600 + i + case when i % 2 = 0 then -16 else 16 end,
        timestamptz '2032-12-01 00:00:00+00' + (i || ' minutes')::interval
      from generate_series(1, 1000) as i
    `;
    const evolution = await readPersonaEvolution(testDb.db);
    const series = evolution.personas.find((entry) => entry.personaId === "kuroz7")!;
    expect(series.points).toHaveLength(1000);
    expect(series.points[0]).toMatchObject({
      season: "2032-12",
      before: 1501,
      after: 1485,
      delta: -16,
      won: false,
    });
    expect(series.points[999]).toMatchObject({
      before: 2500,
      after: 2516,
      delta: 16,
      won: true,
    });
    for (let index = 1; index < series.points.length; index += 1) {
      expect(series.points[index]!.at).toBeGreaterThanOrEqual(series.points[index - 1]!.at);
    }
    expect(
      evolution.rankedPoints.find((entry) => entry.personaId === "kuroz7")!.points,
    ).toHaveLength(1000);
  });
});
