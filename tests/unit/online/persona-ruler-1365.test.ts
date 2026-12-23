/**
 * #1365: a régua das personas. Bateria contra os bots fixos, determinismo com
 * fatias e retomada, versão da régua e controle.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { createBot } from "@/lib/sim/ai";
import { catalogVersion, findPersona, PERSONAS } from "@/server/online/personas";
import {
  gamesToSeparate,
  playRulerGame,
  rulerBattery,
  rulerGameKey,
  rulerVersion,
  summarizeGroup,
  summarizeRuler,
  type RulerBotFactory,
  type RulerGameSpec,
} from "@/server/online/personas/ruler";
import {
  fileRulerCache,
  measurementsOf,
  parsePersonaMeasureArgs,
  resolvePersonaMeasureDatabaseUrl,
  runPersonaMeasure,
  type PersonaMeasureOptions,
} from "../../../tools/persona-measure";

const dir = mkdtempSync(path.join(tmpdir(), "rb-persona-ruler-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const persona = findPersona("kuroz7")!;
const subject = { persona, version: catalogVersion(persona), player: "heuristic" } as const;
const versionOf = async (p: typeof persona) => catalogVersion(p);

const args = (...extra: string[]) =>
  parsePersonaMeasureArgs(["--", "--personas=kuroz7,VoidMuncher", "--pairs=1", ...extra]);

/** Motor falso, determinístico pela chave. */
const fake = (spec: RulerGameSpec) => {
  const n = [...rulerGameKey(spec)].reduce((sum, c) => sum + c.charCodeAt(0), 0);
  return { won: n % 2 === 0, turns: 8 + (n % 5), points: n % 9, botPoints: n % 7, error: null };
};

const run = (options: PersonaMeasureOptions, state: string | undefined, play = fake) =>
  runPersonaMeasure(options, {
    cache: fileRulerCache(state, options.shard.index),
    versionOf,
    rulerVersion: "r1-test",
    shouldStop: () => options.replayOnly,
    play,
  });

describe("#1365 bateria", () => {
  it("usa as mesmas seeds e decks para toda persona, com os lados trocados", () => {
    const specs = rulerBattery(subject, { rulerVersion: "r1-test", pairs: 2 });
    expect(specs).toHaveLength(8 * 2 * 4 * 2);
    const slot = (s: RulerGameSpec) => `${s.level}|${s.deckIndex}|${s.pair}|${s.personaSeat}`;
    const other = findPersona("VoidMuncher")!;
    const theirs = rulerBattery(
      { persona: other, version: catalogVersion(other), player: "planner" },
      { rulerVersion: "r1-test", pairs: 2 },
    );
    expect(theirs.map(slot)).toEqual(specs.map(slot));
    expect(specs.filter((s) => s.personaSeat === "p1")).toHaveLength(specs.length / 2);
    // Menos pares é o começo da bateria maior.
    const small = rulerBattery(subject, { rulerVersion: "r1-test", pairs: 1 });
    expect(specs.slice(0, small.length).map(slot)).toEqual(small.map(slot));
  });

  it("joga partidas de verdade e repete o resultado", () => {
    const specs = rulerBattery(subject, { rulerVersion: "r1-test", pairs: 1, levels: ["facil"] });
    for (const spec of specs.slice(0, 2)) {
      const result = playRulerGame(spec);
      expect(result.error).toBeNull();
      expect(result.won).not.toBeNull();
      expect(result.turns).toBeGreaterThan(1);
      expect(playRulerGame(spec)).toEqual(result);
    }
  }, 120_000);

  it("resume por persona, versão, jogador e bot, e a média do grupo com margem", () => {
    const played = rulerBattery(subject, { rulerVersion: "r1-test", pairs: 1 }).map((spec) => ({
      spec,
      result: { won: spec.personaSeat === "p1", turns: 10, points: 8, botPoints: 4, error: null },
    }));
    const rows = summarizeRuler(played);
    expect(rows).toHaveLength(4);
    expect(rows[0]).toMatchObject({
      personaId: "kuroz7",
      personaVersion: 0,
      player: "heuristic",
      games: 16,
      wins: 8,
      avgTurns: 10,
      avgPoints: 8,
      avgBotPoints: 4,
    });
    expect(rows[0]!.interval.low).toBeLessThan(0.5);
    expect(rows[0]!.interval.high).toBeGreaterThan(0.5);
    const group = summarizeGroup(rows);
    expect(group).toHaveLength(4);
    expect(group[0]!.margin).toBeCloseTo((rows[0]!.interval.high - rows[0]!.interval.low) / 2);
  });

  it("na média do grupo, cada persona pesa igual mesmo com a bateria pela metade", () => {
    const row = summarizeRuler(
      rulerBattery(subject, { rulerVersion: "r1-test", pairs: 1, levels: ["facil"] }).map(
        (spec) => ({
          spec,
          result: { won: true, turns: 10, points: 8, botPoints: 4, error: null },
        }),
      ),
    )[0]!;
    const [group] = summarizeGroup([
      row,
      { ...row, personaId: "VoidMuncher", games: 64, wins: 0, winRate: 0 },
    ]);
    expect(group).toMatchObject({ personas: 2, games: 80, wins: 16, winRate: 0.5 });
  });

  it("diz quantas partidas separam 5 pontos", () => {
    expect(gamesToSeparate(0.5)).toBeGreaterThan(1_500);
    expect(gamesToSeparate(0.5)).toBeLessThan(1_600);
    expect(gamesToSeparate(0.9)).toBeLessThan(gamesToSeparate(0.5));
  });
});

describe("#1365 personas:measure", () => {
  it("dá o mesmo resultado inteiro, fatiado em processos e retomado", async () => {
    const whole = await run(args(), undefined);
    expect(whole.complete).toBe(true);
    expect(whole.rows).toHaveLength(8);
    expect(whole.sampleSize.at(-1)).toMatchObject({ level: "all", gamesPerVersion: 64 });

    const state = path.join(dir, "shards");
    let budget = 30;
    const interrupted = await runPersonaMeasure(args("--shard=0/2"), {
      cache: fileRulerCache(state, 0),
      versionOf,
      rulerVersion: "r1-test",
      shouldStop: () => budget-- <= 0,
      play: fake,
    });
    expect(interrupted.complete).toBe(false);
    expect(measurementsOf(interrupted)).toHaveLength(0);
    await run(args("--shard=1/2"), state);
    await run(args("--shard=0/2"), state);
    const replayed = await run(args(`--state=${state}`, "--replay-only"), state, () => {
      throw new Error("replay must not play");
    });
    expect(replayed).toEqual(whole);
    expect(measurementsOf(replayed)).toHaveLength(8);
  });

  it("cortada em 1/8, cada deck do bot aparece o mesmo número de vezes em cada nível", async () => {
    const all = PERSONAS.map((p) => p.id).join(",");
    const options = parsePersonaMeasureArgs([`--personas=${all}`, "--pairs=1"]);
    const total = PERSONAS.length * 8 * 4 * 2;
    const seen: RulerGameSpec[] = [];
    let left = total / 8;
    const report = await runPersonaMeasure(options, {
      cache: fileRulerCache(undefined, 0),
      versionOf,
      rulerVersion: "r1-test",
      shouldStop: () => left-- <= 0,
      play: (spec) => {
        seen.push(spec);
        return fake(spec);
      },
    });
    for (const level of ["facil", "normal", "dificil", "mestre"]) {
      const counts = Array.from(
        { length: 8 },
        (_, deck) => seen.filter((s) => s.level === level && s.deckIndex === deck).length,
      );
      expect(counts).toEqual(Array(8).fill(6));
    }
    expect(report.group.map((row) => row.decks)).toEqual([8, 8, 8, 8]);
    expect(report.warnings).toEqual([]);
  });

  it("a bateria inteira dá os mesmos números em qualquer ordem, e o corte avisa os decks", async () => {
    const whole = await run(args(), undefined);
    const direct = summarizeRuler(
      ["kuroz7", "VoidMuncher"].flatMap((id) => {
        const who = findPersona(id)!;
        const one = { persona: who, version: catalogVersion(who), player: "heuristic" } as const;
        return rulerBattery(one, { rulerVersion: "r1-test", pairs: 1 }).map((spec) => ({
          spec,
          result: fake(spec),
        }));
      }),
    );
    expect(whole.rows).toEqual(direct);
    expect(whole.group).toEqual(summarizeGroup(direct));
    expect(whole.warnings).toEqual([]);

    let left = 16;
    const cut = await runPersonaMeasure(args(), {
      cache: fileRulerCache(undefined, 0),
      versionOf,
      rulerVersion: "r1-test",
      shouldStop: () => left-- <= 0,
      play: fake,
    });
    expect(cut.group.map((row) => row.decks)).toEqual([2, 2, 2, 2]);
    expect(cut.warnings[0]).toBe("heuristic vs facil: only 2 of 8 bot decks covered");
  });

  it("não mistura partidas de outra versão da régua", async () => {
    const state = path.join(dir, "versions");
    await run(args(), state);
    const other = await runPersonaMeasure(args(`--state=${state}`, "--replay-only"), {
      cache: fileRulerCache(state, 0),
      versionOf,
      rulerVersion: "r1-changed",
      shouldStop: () => true,
      play: fake,
    });
    expect(other.games).toBe(0);
    expect(other.complete).toBe(false);
  });

  const control = () =>
    parsePersonaMeasureArgs([
      "--personas=kuroz7",
      "--control=kuroz7",
      "--levels=facil",
      "--pairs=2",
    ]);

  it("controle: a persona enfraquecida não aparece melhor que a original", async () => {
    const report = await runPersonaMeasure(control(), {
      cache: fileRulerCache(undefined, 0),
      versionOf,
      rulerVersion: "r1-test",
    });
    expect(report.errors).toEqual([]);
    expect(report.control!.difference.games).toBe(32);
    // 32 partidas reais não provam nem o sinal: ele muda a cada PR de motor (#1406, #1413).
    // Aqui basta que a enfraquecida não seja melhor fora do IC95%; a direção é do teste abaixo.
    expect(report.control!.difference.interval.low).toBeLessThanOrEqual(0);
  }, 900_000);

  it("controle: diferença clara não empata no IC95%", async () => {
    const report = await runPersonaMeasure(control(), {
      cache: fileRulerCache(undefined, 0),
      versionOf,
      rulerVersion: "r1-test",
      // A original ganha 3 decks em cada 4; a enfraquecida (skill 0), 1 em 4.
      play: (spec) => ({
        won: (spec.deckIndex % 4 === 0) === (spec.persona.skill === 0),
        turns: 8,
        points: 4,
        botPoints: 4,
        error: null,
      }),
    });
    expect(report.control!.difference.games).toBe(32);
    expect(report.control!.difference.interval.high).toBeLessThan(0);
  });

  it("valida os argumentos e recusa banco de fora sem autorização", () => {
    expect(() => args("--apply")).toThrow(/--store=postgres/);
    expect(() => args("--apply", "--store=postgres", "--budget=8")).toThrow(/planner budget/);
    expect(args("--personas=kuroz7,kuroz7", "--levels=facil,facil")).toMatchObject({
      levels: ["facil"],
      personas: [{ id: "kuroz7" }],
    });
    expect(() =>
      resolvePersonaMeasureDatabaseUrl(
        args("--store=postgres", "--database-url=postgresql://u:p@db.example.com:5432/postgres"),
      ),
    ).toThrow(/--allow-production/);
  });
});

describe("#1365 versão da régua", () => {
  const short = { probes: 1, probeSteps: 40 };

  it("é estável e muda quando um bot muda de comportamento ou a seed muda", () => {
    const version = rulerVersion(short);
    expect(version).toMatch(/^r1-[0-9a-f]{16}$/);
    expect(rulerVersion(short)).toBe(version);
    // Só o Easy muda: passa a escolher a última jogada legal.
    const changed: RulerBotFactory = (level, seed, options) => {
      const bot = createBot(level, seed, options);
      if (level !== "facil") return bot;
      return {
        name: bot.name,
        choose: (input) =>
          input.legal.filter((intent) => intent.type !== "concede").at(-1) ?? bot.choose(input),
      };
    };
    expect(rulerVersion({ ...short, botFactory: changed })).not.toBe(version);
    expect(rulerVersion({ ...short, seed: 1 })).not.toBe(version);
  }, 300_000);
});
