/**
 * Tabela de força das personas (#1501): a régua pareada, a escolha das fortes e
 * o JSON versionado que o servidor consome.
 */

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { TOURNAMENT_DECKS } from "@/lib/sim/cards";
import { PERSONAS } from "@/server/online/personas";
import table from "@/lib/sim/ai/data/persona-strength.json";
import {
  playStrengthGame,
  strengthEntrants,
  strengthJobs,
  strengthTable,
  strongestIds,
  type StrengthGame,
} from "../../../tools/persona-strength";

const META = { commit: "abc", measuredAt: "2026-01-01T00:00:00.000Z" };

describe("régua de força das personas", () => {
  it("mede as personas do catálogo e cada deck com a heurística padrão", () => {
    expect(strengthEntrants().map((entrant) => entrant.key)).toEqual([
      ...PERSONAS.map((persona) => persona.id),
      ...TOURNAMENT_DECKS.map((deck) => `deck:${deck.id}`),
    ]);
  });

  it("dá a todo participante os mesmos adversários, pares e assentos", () => {
    const jobs = strengthJobs(["a", "b"], 2);
    const slots = (key: string) =>
      jobs.filter((job) => job.key === key).map((job) => [job.opponentDeckId, job.pair, job.seat]);
    expect(slots("a")).toEqual(slots("b"));
    expect(slots("a")).toHaveLength(2 * TOURNAMENT_DECKS.length * 2);
    expect(slots("a").filter(([, , seat]) => seat === "p1")).toHaveLength(
      2 * TOURNAMENT_DECKS.length,
    );
  });

  it("repete a mesma partida com o mesmo resultado", () => {
    const entrant = strengthEntrants()[0]!;
    const job = strengthJobs([entrant.key], 1)[0]!;
    const first = playStrengthGame(entrant, job);
    expect(first.won).not.toBeNull();
    expect(playStrengthGame(entrant, job)).toEqual(first);
  }, 60_000);

  it("conta cada partida uma vez e deixa as inacabadas de fora", () => {
    const [a] = PERSONAS;
    const game = (pair: number, won: boolean | null): StrengthGame => ({
      key: a!.id,
      opponentDeckId: TOURNAMENT_DECKS[0]!.id,
      pair,
      seat: "p1",
      won,
    });
    const built = strengthTable(
      [game(0, true), game(0, true), game(1, false), game(2, null)],
      META,
    );
    expect(built.personas.find((row) => row.id === a!.id)).toEqual(
      expect.objectContaining({ games: 2, wins: 1, winRate: 0.5 }),
    );
  });

  it("soma na linha de cada persona as partidas das personas do mesmo deck", () => {
    const [first, second] = PERSONAS.filter(
      (persona) => persona.tournamentDeckId === PERSONAS[0]!.tournamentDeckId,
    );
    const game = (key: string, won: boolean): StrengthGame => ({
      key,
      opponentDeckId: TOURNAMENT_DECKS[0]!.id,
      pair: 0,
      seat: "p1",
      won,
    });
    const built = strengthTable([game(first!.id, true), game(second!.id, false)], META);
    expect(built.personas.map((row) => [row.id, row.games, row.winRate])).toEqual(
      expect.arrayContaining([
        [first!.id, 2, 0.5],
        [second!.id, 2, 0.5],
      ]),
    );
  });

  it("mede o planejador por deck e dá a taxa do deck a cada persona dele", () => {
    const deckId = TOURNAMENT_DECKS[0]!.id;
    expect(strengthEntrants("planner").map((entrant) => entrant.deckId)).toEqual(
      TOURNAMENT_DECKS.map((deck) => deck.id),
    );
    const built = strengthTable(
      [{ key: `planner:${deckId}`, opponentDeckId: deckId, pair: 0, seat: "p1", won: true }],
      META,
      "planner",
    );
    expect(built.player).toBe("planner");
    expect(built.decks).toEqual([expect.objectContaining({ deckId, games: 1, winRate: 1 })]);
    expect(built.personas.map((row) => row.id).sort()).toEqual(
      PERSONAS.filter((persona) => persona.tournamentDeckId === deckId)
        .map((persona) => persona.id)
        .sort(),
    );
  });

  it("chama de fortes quem alcança a melhor persona do 4º deck", () => {
    const row = (id: string, deckId: string, winRate: number) => ({ id, deckId, winRate });
    const rows = [
      row("a1", "a", 0.8),
      row("a2", "a", 0.75),
      row("b1", "b", 0.7),
      row("c1", "c", 0.65),
      row("a3", "a", 0.62),
      row("d1", "d", 0.6),
      row("d2", "d", 0.6),
      row("e1", "e", 0.5),
    ];
    expect(strongestIds(rows)).toEqual(["a1", "a2", "b1", "c1", "a3", "d1", "d2"]);
  });
});

describe("tabela versionada", () => {
  it("cobre o catálogo inteiro com amostra equilibrada entre os decks", () => {
    expect(table.personas.map((row) => row.id).sort()).toEqual(
      PERSONAS.map((persona) => persona.id).sort(),
    );
    expect(table.decks.map((row) => row.deckId).sort()).toEqual(
      TOURNAMENT_DECKS.map((deck) => deck.id).sort(),
    );
    // ~160 partidas por participante; a linha da persona soma as três do deck.
    for (const row of table.decks) expect(row.games).toBeGreaterThanOrEqual(150);
    for (const row of table.personas) expect(row.games).toBeGreaterThanOrEqual(450);
  });

  it("tem a lista de fortes que a regra dá, em 4 decks ou mais", () => {
    expect(table.strong).toEqual(strongestIds(table.personas));
    const decks = new Set(
      table.personas.filter((row) => table.strong.includes(row.id)).map((row) => row.deckId),
    );
    expect(decks.size).toBeGreaterThanOrEqual(4);
  });

  it("não vai para o pacote do navegador pelo index dos bots", () => {
    expect(readFileSync("src/lib/sim/ai/index.ts", "utf8")).not.toContain("persona-strength");
  });
});
