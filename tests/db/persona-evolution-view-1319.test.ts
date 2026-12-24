/**
 * #1319: o que a aba Evolution mostra, em cada situação (sem migration, vazia,
 * uma medição, bateria incompleta, régua nova), a partir de medições sintéticas
 * no Postgres. Os números esperados foram calculados à mão.
 */
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildEvolutionView } from "@/app/admin/personas/evolution-view";
import type { EvolutionView, ReadyView } from "@/app/admin/personas/evolution-types";
import {
  savePersonaMeasurements,
  type PersonaMeasurementInput,
} from "@/lib/db/persona-measurements";
import { appendPersonaVersion, listPersonaVersions } from "@/lib/db/persona-versions";
import { catalogVersion, currentVersion, findPersona, nextVersion } from "@/server/online/personas";
import { readPersonaEvolution } from "@/server/online/personas/evolution";
import { createTestDatabase, requireDatabaseUrl, type TestDatabase } from "./support/test-database";

const url = requireDatabaseUrl();
const MIGRATIONS = path.resolve(__dirname, "../../supabase/migrations");
const JAN4 = Date.UTC(2027, 0, 4, 12);
const JAN11 = Date.UTC(2027, 0, 11, 12);
const JAN18 = Date.UTC(2027, 0, 18, 12);
const BOTS = ["facil", "normal", "dificil", "mestre"] as const;

let testDb: TestDatabase;
const older: { db: TestDatabase; folder: string }[] = [];

function withoutMigrations(fromIdx: number): string {
  const dir = mkdtempSync(path.join(tmpdir(), "rb-migrations-1319-"));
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

beforeAll(async () => {
  testDb = await createTestDatabase("rb_evolution_view", { url });
  for (const idx of [19, 20]) {
    const folder = withoutMigrations(idx);
    const db = await createTestDatabase(`rb_evolution_view_pre${idx}`, {
      url,
      migrationsFolder: folder,
    });
    older.push({ db, folder });
  }
});

afterAll(async () => {
  await testDb?.drop();
  for (const { db, folder } of older) {
    await db.drop();
    rmSync(folder, { recursive: true, force: true });
  }
});

beforeEach(async () => {
  await testDb.db.execute(sql`delete from persona_measurements`);
  await testDb.db.execute(sql`delete from persona_versions`);
});

interface RowSpec {
  readonly deck?: string;
  version?: number;
  wins?: number;
  decks?: number;
  round?: string;
  at?: number;
  ruler?: string;
  rulerBots?: Record<string, string>;
  rulerDecks?: string;
  rulerSeeds?: string;
  /** Diferença pareada contra `version`, com margem `± half`. */
  paired?: { version: number; difference: number; half: number };
}

/** Uma medição por bot: 4 pares, 64 partidas (8 por deck). */
function rows(personaId: string, spec: RowSpec = {}): PersonaMeasurementInput[] {
  const version = spec.version ?? 0;
  const wins = spec.wins ?? 32;
  const decks = spec.decks ?? 8;
  const deckResults = Array.from({ length: decks }, (_, deckIndex) => ({
    deckIndex,
    games: 8,
    wins: Math.floor(wins / decks) + (deckIndex < wins % decks ? 1 : 0),
  }));
  return BOTS.map((botLevel) => ({
    rulerVersion: spec.ruler ?? "r1-aaaaaaaaaaaaaaaa",
    personaId,
    personaVersion: version,
    player: "heuristic",
    botLevel,
    deckId:
      spec.deck ??
      (version === 0 ? findPersona(personaId)!.tournamentDeckId : "reksai-void-burrower"),
    games: decks * 8,
    wins,
    unfinished: 0,
    ciLow: 0,
    ciHigh: 1,
    avgTurns: 14,
    avgPoints: 6,
    avgBotPoints: 6,
    roundId: spec.round ?? "round-1",
    pairs: 4,
    botDecks: deckResults.map((deck) => deck.deckIndex),
    deckResults,
    pairedVersion: spec.paired?.version ?? null,
    pairedGames: spec.paired ? 64 : null,
    pairedDifference: spec.paired?.difference ?? null,
    pairedCiLow: spec.paired ? spec.paired.difference - spec.paired.half : null,
    pairedCiHigh: spec.paired ? spec.paired.difference + spec.paired.half : null,
    rulerBots: spec.rulerBots ?? { facil: "1", normal: "1", dificil: "1", mestre: "1" },
    rulerDecks: spec.rulerDecks ?? "d1",
    rulerSeeds: spec.rulerSeeds ?? "s1",
    measuredAt: spec.at ?? JAN4,
  }));
}

async function save(...groups: PersonaMeasurementInput[][]): Promise<void> {
  expect(await savePersonaMeasurements(testDb.db, groups.flat())).toBe(true);
}

async function deckChange(personaId: string): Promise<void> {
  const persona = findPersona(personaId)!;
  const record = nextVersion(
    persona,
    catalogVersion(persona),
    { deckId: "reksai-void-burrower", reason: "deck change: test" },
    JAN11,
  );
  expect(await appendPersonaVersion(testDb.db, record)).toBe(true);
}

async function view(db: TestDatabase = testDb, ruler?: string): Promise<EvolutionView> {
  const evolution = await readPersonaEvolution(db.db, { player: "heuristic" });
  return buildEvolutionView(evolution, { art: {}, ruler });
}

async function ready(ruler?: string): Promise<ReadyView> {
  const result = await view(testDb, ruler);
  if (result.state !== "ready") throw new Error("expected data");
  return result;
}

const rowOf = (result: ReadyView, id: string) =>
  result.list.sections.flatMap((section) => section.rows).find((row) => row.id === id)!;
const sectionOf = (result: ReadyView, id: string) =>
  result.list.sections.find((section) => section.rows.some((row) => row.id === id))!.key;

/** Duas rodadas: kuroz7 muda de deck com a diferença pareada dada; VoidMuncher fica. */
async function twoRounds(wins: number, difference: number, half: number): Promise<ReadyView> {
  await deckChange("kuroz7");
  await save(rows("kuroz7"), rows("VoidMuncher"));
  await save(
    rows("kuroz7", {
      version: 1,
      wins,
      round: "round-2",
      at: JAN11,
      paired: { version: 0, difference, half },
    }),
  );
  return ready();
}

describe("#1479 volta ao deck de origem", () => {
  it("aparece no histórico como uma troca de deck, com o motivo", async () => {
    await deckChange("kuroz7");
    const persona = findPersona("kuroz7")!;
    const [first] = (await listPersonaVersions(testDb.db, persona.id))!;
    const reason =
      "deck change: back to Kennen - Heart of the Tempest, which had fewer than 2 personas";
    const back = nextVersion(
      persona,
      currentVersion(persona, [first!]),
      { deckId: persona.tournamentDeckId, reason },
      JAN11 + 1,
    );
    expect(await appendPersonaVersion(testDb.db, back)).toBe(true);
    await save(rows("kuroz7"));

    const [latest] = rowOf(await ready(), "kuroz7").detail.versions;
    expect(latest).toMatchObject({
      label: "v2",
      note: `D${reason.slice(1)}`,
      what: { kind: "deck", items: [{ from: "Rek'sai", to: "Kennen" }] },
    });
  });
});

describe("#1319 sem medição", () => {
  it("abre e explica sem a 0019 e sem a 0020", async () => {
    for (const { db } of older) {
      const result = await view(db);
      expect(result).toMatchObject({
        state: "empty",
        title: "No measurements yet",
        command: "pnpm personas:measure -- --apply",
      });
      expect((result as { note: string }).note).toContain("measurement tables");
    }
  });

  it("abre e explica com as tabelas vazias", async () => {
    const result = await view();
    expect(result).toMatchObject({ state: "empty", title: "No measurements yet" });
    expect((result as { note: string }).note).not.toContain("measurement tables");
  });
});

describe("#1319 uma medição só", () => {
  it("mostra as taxas como ponto de partida, sem veredito de mudança", async () => {
    await save(rows("kuroz7", { wins: 48 }), rows("VoidMuncher", { wins: 16 }));
    const result = await ready();
    expect(result.verdict.title).toBe("This is the starting point");
    expect(result.verdict.change).toBeNull();
    expect(result.compared).toBe(false);
    // (48 + 16) / 128 = 50% contra cada bot.
    expect(result.tiles.map((tile) => [tile.bot, Math.round(tile.rate!.value)])).toEqual([
      ["Easy", 50],
      ["Normal", 50],
      ["Hard", 50],
      ["Master", 50],
    ]);
    expect(result.tiles[0]!.change).toBeNull();
    expect(result.list.title).toBe("Where each persona starts");
    expect(result.list.sections[0]!.rows.map((row) => [row.id, row.main])).toEqual([
      ["kuroz7", "75%"],
      ["VoidMuncher", "25%"],
    ]);
    expect(result.facts).toContainEqual({ label: "Games per version", value: "256", warn: false });
    expect(result.facts).toContainEqual({ label: "Personas", value: "2 of 24", warn: true });
    expect(result.banner).toBeNull();
  });
});

describe("#1319 o topo não exagera", () => {
  it("improving só com a margem inteira acima de zero", async () => {
    const result = await twoRounds(48, 0.25, 0.1);
    // kuroz7: +25 com ±5 nos quatro bots juntos; média com o VoidMuncher: +12,5 ±2,5.
    expect(result.verdict.title).toBe("The group is improving");
    expect(result.verdict.body).toContain("the 2 personas win 13 more");
    expect(result.verdict.body).toContain("from +10 to +15");
    expect(rowOf(result, "kuroz7")).toMatchObject({ main: "+25", small: "+20 to +30" });
    expect(sectionOf(result, "kuroz7")).toBe("up");
    expect(sectionOf(result, "VoidMuncher")).toBe("same");
    // Easy: (+25 + 0) / 2 = +12,5 com margem 10 / 2 = 5; (48 + 32) / 128 = 62,5%.
    const easy = result.tiles[0]!;
    expect(easy.change).toMatchObject({ text: "+12.5", margin: "±5.0", tone: "up" });
    expect(easy.points.map((point) => point!.rate)).toEqual([50, 62.5]);
    const history = rowOf(result, "kuroz7").detail.versions;
    expect(history.map((entry) => [entry.label, entry.chip.text])).toEqual([
      ["v1", "Better"],
      ["v0", "Start"],
    ]);
    expect(history[0]!.what!.kind).toBe("deck");
    expect(history[0]!.result).toBe("75% of 256 games, +25 from v0 (+20 to +30)");
  });

  it("getting worse só com a margem inteira abaixo de zero", async () => {
    const result = await twoRounds(16, -0.25, 0.1);
    expect(result.verdict.title).toBe("The group is getting worse");
    expect(result.verdict.body).toContain("win 13 fewer");
    expect(sectionOf(result, "kuroz7")).toBe("down");
    expect(rowOf(result, "kuroz7").main).toBe("−25");
  });

  it("com o zero dentro da margem diz que ainda não dá para saber", async () => {
    const result = await twoRounds(35, 0.05, 0.12);
    // pareada ±12 em cada bot → ±6 nos quatro: −1 a +11; no grupo: −0,5 a +5,5.
    expect(result.verdict.title).toBe("Too early to tell");
    expect(sectionOf(result, "kuroz7")).toBe("flat");
    expect(rowOf(result, "kuroz7").small).toBe("−1 to +11");
    expect(result.verdict.body).toContain("from −0.5 to +6");
  });

  it("sem diferença pareada contra o começo, usa duas amostras independentes", async () => {
    await save(rows("kuroz7"));
    await save(rows("kuroz7", { version: 1, wins: 48, round: "round-2", at: JAN11 }));
    const result = await ready();
    // Wilson de 128/256 e 192/256, Newcombe: +25, de +17 a +33.
    expect(rowOf(result, "kuroz7")).toMatchObject({ main: "+25", small: "+17 to +33" });
    // Sem pareada contra a anterior, a versão não ganha veredito.
    expect(rowOf(result, "kuroz7").detail.versions[0]!.chip.text).toBe("Can’t compare");
  });
});

describe("#1319 versão que não muda jogada", () => {
  it("aparece como No effect on play, sem melhora nem piora", async () => {
    const persona = findPersona("kuroz7")!;
    const catalog = catalogVersion(persona);
    const record = nextVersion(
      persona,
      catalog,
      { weights: { ...catalog.weights, hold: catalog.weights.hold + 0.25 }, reason: "learning: x" },
      JAN11,
    );
    expect(await appendPersonaVersion(testDb.db, record)).toBe(true);
    await save(rows("kuroz7"));
    const single = await ready();
    // Uma rodada só: ponto de partida, e a versão nova já aparece sem efeito.
    expect(single.verdict.title).toBe("This is the starting point");
    expect(rowOf(single, "kuroz7").detail.versions[0]!.chip.text).toBe("No effect on play");

    await save(rows("VoidMuncher", { round: "round-2", at: JAN11 }));
    const result = await ready();
    expect(result.verdict.title).toBe("Nothing has changed yet");
    expect(result.tiles[0]!.change).toBeNull();
    expect(sectionOf(result, "kuroz7")).toBe("same");
    const detail = rowOf(result, "kuroz7").detail;
    expect(detail.versions[0]!.chip.text).toBe("No effect on play");
    expect(detail.versions[0]!.what!.kind).toBe("weights");
    expect(detail.footnote).toContain("No effect on play");
  });
});

describe("#1476 pesos de estilo novos no histórico", () => {
  it("aparecem com o nome em inglês, não com a chave", async () => {
    const persona = findPersona("flickerfox")!;
    const catalog = catalogVersion(persona);
    const record = nextVersion(
      persona,
      catalog,
      {
        weights: {
          ...catalog.weights,
          reserve: catalog.weights.reserve + 0.2,
          caution: catalog.weights.caution - 0.2,
        },
        reason: "learning: x",
      },
      JAN11,
    );
    expect(await appendPersonaVersion(testDb.db, record)).toBe(true);
    await save(rows("flickerfox"));
    const what = rowOf(await ready(), "flickerfox").detail.versions[0]!.what!;
    // A ordem segue o jsonb.
    expect(what.items.map((item) => item.name).sort()).toEqual(["Exposed units", "Held Energy"]);
  });
});

describe("#1319 versão nova ainda sem medição", () => {
  it("não diz que joga igual ao começo", async () => {
    await deckChange("kuroz7");
    await save(rows("kuroz7"), rows("VoidMuncher"));
    await save(rows("VoidMuncher", { version: 1, round: "round-2", at: JAN11 }));
    const result = await ready();
    expect(sectionOf(result, "kuroz7")).toBe("unmeasured");
    expect(rowOf(result, "kuroz7")).toMatchObject({ main: "–", small: "v1 not measured" });
    expect(rowOf(result, "kuroz7").detail.versions[0]!.chip.text).toBe("Not measured yet");
  });
});

/** Uma v2 com outro deck, ainda sem medição, depois da v1 (Rek'sai). */
async function unmeasuredSecondChange(): Promise<void> {
  const persona = findPersona("kuroz7")!;
  const first = nextVersion(
    persona,
    catalogVersion(persona),
    { deckId: "reksai-void-burrower", reason: "deck change: test" },
    JAN11,
  );
  const second = nextVersion(
    persona,
    first,
    { deckId: persona.tournamentDeckId, reason: "deck change: back" },
    JAN18,
  );
  expect(await appendPersonaVersion(testDb.db, second)).toBe(true);
}

describe("#1319 a linha mostra a versão medida", () => {
  it("o ganho é da v1, mesmo com uma v2 de outro deck sem medição", async () => {
    await twoRounds(48, 0.25, 0.1);
    await unmeasuredSecondChange();
    const result = await ready();
    expect(rowOf(result, "kuroz7")).toMatchObject({
      sub: "Rek'sai · v1 · v2 not measured",
      main: "+25",
    });
    expect(rowOf(result, "VoidMuncher").sub).toBe("Sett · no new version");
  });

  it("no ponto de partida, deck e arte são os da versão medida", async () => {
    await save(rows("kuroz7"));
    await deckChange("kuroz7");
    const evolution = await readPersonaEvolution(testDb.db, { player: "heuristic" });
    const art = { "Kennen - Heart of the Tempest": "kennen.png" };
    const result = buildEvolutionView(evolution, { art }) as ReadyView;
    expect(result.compared).toBe(false);
    expect(rowOf(result, "kuroz7")).toMatchObject({
      sub: "Kennen · rusher · v1 not measured",
      art: "kennen.png",
    });
  });
});

describe("#1319 bot sem medição numa rodada", () => {
  const column = (result: ReadyView, bot: number) =>
    result.tiles[bot]!.points.map((point) => (point === null ? null : Math.round(point.rate)));

  it("a rodada só com Easy não empurra os outros bots de data", async () => {
    await save(rows("kuroz7"));
    await save(rows("kuroz7", { version: 1, wins: 64, round: "round-2", at: JAN11 }).slice(0, 1));
    const third = { version: 2, wins: 48, round: "round-3", at: JAN18 };
    await save(rows("kuroz7", { ...third, deck: "diana-scorn-of-the-moon" }));
    const result = await ready();
    expect(result.roundDates).toEqual(["Jan 4", "Jan 11", "Jan 18"]);
    expect(column(result, 0)).toEqual([50, 100, 75]);
    for (const bot of [1, 2, 3]) expect(column(result, bot)).toEqual([50, null, 75]);
    expect(result.tiles[1]!.points[2]!.date).toBe("Jan 18");
    expect(result.tiles[0]!.points[1]!.complete).toBe(false);
  });

  it("primeira rodada só com Easy: os outros começam vazios, sem 0%", async () => {
    await save(rows("kuroz7").slice(0, 1));
    const partial = await ready();
    expect(partial.tiles[1]!.rate).toBeNull();
    await save(rows("kuroz7", { version: 1, wins: 48, round: "round-2", at: JAN11 }));
    const result = await ready();
    expect(column(result, 0)).toEqual([50, 75]);
    expect(column(result, 1)).toEqual([null, 75]);
  });
});

describe("#1319 bateria incompleta", () => {
  it("a única medição incompleta não é comparada", async () => {
    await save(rows("kuroz7", { decks: 5, wins: 20 }));
    const result = await ready();
    expect(result.verdict.title).toBe("This measurement can’t be compared");
    expect(result.verdict.body).toContain("5 of the 8 bot decks");
    expect(result.tiles[0]!.rate!.hollow).toBe(true);
    expect(sectionOf(result, "kuroz7")).toBe("start");
  });

  it("a última com decks faltando fica de fora e a tela avisa", async () => {
    await deckChange("kuroz7");
    await save(rows("kuroz7"), rows("VoidMuncher"));
    // Segunda rodada completa: o VoidMuncher numa versão nova.
    await save(rows("VoidMuncher", { version: 1, round: "round-2", at: JAN11 }));
    await save(rows("kuroz7", { version: 1, decks: 5, wins: 40, round: "round-3", at: JAN18 }));
    const result = await ready();
    expect(result.banner).toMatchObject({
      kind: "incomplete",
      strong: "The Jan 18 measurement can’t be compared.",
    });
    expect(result.banner!.text).toContain("5 of the 8 bot decks");
    expect(rowOf(result, "kuroz7").main).toBe("Same");
    expect(rowOf(result, "kuroz7").detail.versions[0]!.chip.text).toBe(
      "Can’t compare: 5 of 8 decks",
    );
    expect(result.tiles[0]!.points.at(-1)!.complete).toBe(false);
    expect(Math.round(result.tiles[0]!.rate!.value)).toBe(50);
  });
});

describe("#1319 régua nova", () => {
  const cases = [
    [
      { rulerBots: { facil: "1", normal: "1", dificil: "2", mestre: "1" } },
      "Hard changed on Jan 18",
    ],
    [{ rulerDecks: "d2" }, "The bot decks changed on Jan 18"],
    [{ rulerSeeds: "s2" }, "The seeds changed on Jan 18"],
  ] as const;

  it.each(cases)("recomeça a série e diz o que mudou (%j)", async (changed, said) => {
    await save(rows("kuroz7", { wins: 48 }));
    await save(
      rows("kuroz7", { ruler: "r2-bbbbbbbbbbbbbbbb", round: "round-2", at: JAN18, ...changed }),
    );
    const result = await ready();
    expect(result.banner).toMatchObject({
      kind: "ruler",
      strong: `${said}, so the series started again.`,
      link: { label: "See the previous series", ruler: "r1-aaaaaaaaaaaaaaaa" },
    });
    expect(result.verdict.title).toBe("A new starting point");
    expect(Math.round(result.tiles[0]!.rate!.value)).toBe(50);

    const previous = await ready("r1-aaaaaaaaaaaaaaaa");
    expect(previous.banner!.kind).toBe("older");
    expect(Math.round(previous.tiles[0]!.rate!.value)).toBe(75);
  });
});
