/**
 * #1318: o comando de aprendizado (`pnpm personas:learn`): rodada completa com
 * relatório, gravação das versões, fatias, retomada e a trava de banco.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { MemoryOnlineStore } from "@/lib/sim/online";
import {
  catalogVersion,
  compatibleDecks,
  currentVersion,
  findPersona,
  nextVersion,
  weightsWithinStyle,
} from "@/server/online/personas";
import type { LearningGameSpec } from "@/server/online/personas/learning";
import {
  fileLearningCache,
  parsePersonaLearnArgs,
  resolvePersonaLearnDatabaseUrl,
  runPersonaLearning,
} from "../../../tools/persona-learn";

const dir = mkdtempSync(path.join(tmpdir(), "rb-persona-learn-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const ids = ["kuroz7", "TempoBlade", "BrassBrawler"];

const args = (...extra: string[]) =>
  parsePersonaLearnArgs([
    "--",
    `--personas=${ids.join(",")}`,
    "--rounds=2",
    "--tune-games=80",
    "--confirm-games=80",
    ...extra,
  ]);

/** A variação vence sempre na rodada 0 e nunca na rodada 1. */
const screen = () => ({ positions: 80, changed: 8 });
const play = (spec: LearningGameSpec) => ({
  candidateWon: spec.round === 0,
  logHash: `${spec.phase}:${spec.pair}:${spec.candidateSeat}`,
});

describe("#1318 personas:learn", () => {
  it("relata o que testou, o que aceitou e o ganho confirmado em seeds novas", async () => {
    const store = new MemoryOnlineStore();
    const report = await runPersonaLearning(
      { ...args(), apply: true },
      { store, cache: fileLearningCache(undefined, 0), now: () => 1_000, play, screen },
    );
    expect(report.totals).toMatchObject({
      variationsTested: 6,
      accepted: 3,
      clearlyWorse: 3,
      gamesUsed: 3 * (160 + 40),
    });
    for (const entry of report.personas) {
      const persona = findPersona(entry.personaId)!;
      expect(weightsWithinStyle(persona.styleId, entry.endWeights)).toBe(true);
      const [accepted] = entry.variations;
      expect(accepted!.confirm).toMatchObject({ games: 80, differingPairs: 40, pairsWon: 40 });
      expect(accepted!.confirm!.interval.low).toBeGreaterThan(0.5);
      expect(entry.applied).toEqual([1]);
      const saved = currentVersion(persona, await store.listPersonaVersions(persona.id));
      expect(saved.weights).toEqual(entry.endWeights);
      expect(saved.reason).toMatch(/^learning: \w+ .+ -> .+; won 40 of 40 decisive new-seed pairs/);
    }
  });

  it("aplica sobre a versão mais nova, sem desfazer uma troca de deck", async () => {
    const store = new MemoryOnlineStore();
    const persona = findPersona("kuroz7")!;
    const other = compatibleDecks(persona.styleId).find(
      (deck) => deck.id !== persona.tournamentDeckId,
    )!;
    let switched = false;
    await runPersonaLearning(
      { ...args("--rounds=1"), personas: [persona], apply: true },
      {
        store,
        cache: fileLearningCache(undefined, 0),
        now: () => 2_000,
        screen,
        play: (spec) => {
          // O servidor troca o deck no meio do aprendizado.
          if (!switched) {
            switched = true;
            void store.appendPersonaVersion(
              nextVersion(
                persona,
                catalogVersion(persona),
                { deckId: other.id, reason: "deck change" },
                1_000,
              ),
            );
          }
          return play(spec);
        },
      },
    );
    const saved = currentVersion(persona, await store.listPersonaVersions(persona.id));
    expect(saved).toMatchObject({ version: 2, previousVersion: 1, deckId: other.id });
    expect(saved.reason).toMatch(/^learning: /);
  });

  it("não grava nada sem --apply e divide as personas entre as fatias", async () => {
    const store = new MemoryOnlineStore();
    const shards = [];
    for (let index = 0; index < 2; index += 1) {
      shards.push(
        await runPersonaLearning(args(`--shard=${index}/2`), {
          store,
          cache: fileLearningCache(undefined, index),
          now: () => 0,
          play,
          screen,
        }),
      );
    }
    expect(shards.map((report) => report.personas.map((entry) => entry.personaId))).toEqual([
      ["kuroz7", "BrassBrawler"],
      ["TempoBlade"],
    ]);
    for (const id of ids) expect(await store.listPersonaVersions(id)).toEqual([]);
  });

  it("retoma do disco e remonta o relatório sem jogar de novo", async () => {
    let played = 0;
    const counting = (spec: LearningGameSpec) => {
      played += 1;
      return play(spec);
    };
    const deps = () => ({
      store: new MemoryOnlineStore(),
      cache: fileLearningCache(dir, 0),
      now: () => 0,
      play: counting,
      screen,
    });
    let left = 50;
    const cut = await runPersonaLearning(args(), { ...deps(), shouldStop: () => left-- <= 0 });
    expect(cut.totals.stopped).toBeGreaterThan(0);
    const full = await runPersonaLearning(args(), deps());
    const total = played;
    expect(total).toBe(full.totals.gamesUsed);
    const replay = await runPersonaLearning(args(), { ...deps(), shouldStop: () => true });
    expect(replay).toEqual(full);
    expect(played).toBe(total);
  });

  it("com --apply exige a amostra padrão de ajuste e de confirmação", () => {
    const apply = (...extra: string[]) =>
      parsePersonaLearnArgs(["--apply", "--store=postgres", ...extra]);
    // 4 vitórias em 4 passam no Wilson: amostra assim não vira versão.
    expect(() => apply("--tune-games=4", "--confirm-games=4")).toThrow(/at least 200/);
    expect(() => apply("--tune-games=199")).toThrow(/at least 200/);
    expect(() => apply("--confirm-games=198")).toThrow(/at least 200/);
    expect(apply().apply).toBe(true);
    // Sem gravar, qualquer amostra serve para olhar.
    expect(parsePersonaLearnArgs(["--tune-games=4"]).tuneGames).toBe(4);
  });

  it("protege o banco e valida os argumentos", () => {
    const remote = "postgresql://u:p@db.example.com:5432/postgres";
    expect(() =>
      resolvePersonaLearnDatabaseUrl(args("--store=postgres", `--database-url=${remote}`)),
    ).toThrow(/--allow-production/);
    expect(
      resolvePersonaLearnDatabaseUrl(
        args("--store=postgres", `--database-url=${remote}`, "--allow-production"),
      ),
    ).toBe(remote);
    expect(() => args("--apply")).toThrow(/--store=postgres/);
    expect(() => args("--rollback=kuroz7")).toThrow(/--store=postgres/);
    expect(() => args("--shard=2/2")).toThrow(/--shard/);
    expect(() => args("--replay-only")).toThrow(/--state/);
    expect(() => parsePersonaLearnArgs(["--personas=nobody"])).toThrow(/Unknown persona/);
  });
});
