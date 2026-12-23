/**
 * #1393: dados da evolução das personas que a régua (#1365) ainda não guardava.
 * Média do grupo com peso igual por deck (cache da primeira medição), diferença
 * pareada comparável, herança só de pesos na heurística, impressão por bot e
 * id determinístico da rodada.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createBot } from "@/lib/sim/ai";
import {
  catalogVersion,
  findPersona,
  nextVersion,
  PERSONAS,
  usableVersion,
  type Persona,
} from "@/server/online/personas";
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

  it("reproduz 65/51/52/50 a partir do cache da primeira medição, sem jogar nada", () => {
    const evidence =
      process.env.RULER_EVIDENCE_DIR ??
      "/home/marcomonteiro/.orca/bots/nasus/factory/evidence/ruler-1365/heur";
    if (!existsSync(path.join(evidence, "games-0.jsonl"))) return;
    // O cache foi gerado antes de o peso `pressure` existir no catálogo: o hash
    // normal do VoidMuncher pode vir com ou sem ele. O controle (persona
    // enfraquecida) tem outro hash e fica de fora.
    const normalHash = (persona: Persona, withPressure: boolean): string => {
      const version = catalogVersion(persona);
      const weights = { ...version.weights } as Record<string, number>;
      if (!withPressure) delete weights.pressure;
      // O mesmo stableHash32 de rulerGameKey, sem duplicar a implementação.
      const encoded = JSON.stringify([persona.skill, persona.style, weights]);
      let hash = 0x811c9dc5;
      for (let index = 0; index < encoded.length; index += 1) {
        hash ^= encoded.charCodeAt(index);
        hash = Math.imul(hash, 0x01000193);
      }
      return (hash >>> 0).toString(16);
    };
    const specsBySlot = new Map<string, RulerGameSpec>();
    const personaById = new Map<string, Persona>();
    for (const p of PERSONAS) {
      personaById.set(p.id, p);
      for (const spec of rulerBattery(
        { persona: p, version: catalogVersion(p), player: "heuristic" },
        { rulerVersion: "r1-92db4d7efe506807", pairs: 1 },
      )) {
        specsBySlot.set(
          `${p.id}|${spec.level}|${spec.deckIndex}|${spec.pair}|${spec.personaSeat}`,
          spec,
        );
      }
    }
    const played = new Map<string, RulerPlayed>();
    for (const file of ["games-0.jsonl", "games-1.jsonl"]) {
      for (const line of readFileSync(path.join(evidence, file), "utf8").split("\n")) {
        if (line === "") continue;
        let entry: { key: string; result: RulerPlayed["result"] };
        try {
          entry = JSON.parse(line);
        } catch {
          continue;
        }
        const [
          rulerVersionKey,
          seed,
          personaId,
          version,
          deck,
          player,
          budget,
          hash,
          level,
          deckIndex,
          pair,
          seat,
        ] = entry.key.split("|");
        const owner = personaById.get(personaId ?? "");
        if (
          owner === undefined ||
          version !== "0" ||
          seed !== String(RULER_SEED) ||
          deck !== catalogVersion(owner).deckId ||
          player !== "heuristic" ||
          budget !== "-" ||
          (hash !== normalHash(owner, true) && hash !== normalHash(owner, false))
        ) {
          continue;
        }
        const slot = `${personaId}|${level}|${deckIndex}|${pair}|${seat}`;
        const spec = specsBySlot.get(slot);
        if (spec === undefined) continue;
        played.set(slot, {
          spec: { ...spec, rulerVersion: rulerVersionKey! },
          result: entry.result,
        });
      }
    }
    // Só o voidmuncher tem 64 jogos a mais do controle nos arquivos; os 509
    // jogos normais são os que batem com o hash do catálogo.
    const rows = summarizeRuler([...played.values()]);
    expect([...played.values()]).toHaveLength(509);
    const group = summarizeGroup(rows);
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
    };
    expect(measurementRoundId(base)).toBe(measurementRoundId({ ...base }));
    expect(measurementRoundId({ ...base, pairs: 2 })).not.toBe(measurementRoundId(base));
    expect(measurementRoundId({ ...base, player: "planner" })).not.toBe(measurementRoundId(base));
    expect(measurementRoundId({ ...base, levels: ["normal"] })).not.toBe(measurementRoundId(base));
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
