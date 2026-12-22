import { describe, expect, it } from "vitest";
import { MemoryOnlineStore, seasonFor } from "@/lib/sim/online";
import {
  PERSONAS,
  PERSONA_RANKED_IDS,
  choosePersonaIntent,
  buildPersonaInput,
  personaRankedId,
  type PersonaPlayer,
} from "@/server/online/personas";
import {
  playPersonaFastMatch,
  recordPersonaFastMatch,
  runPersonaFastBatch,
  summarizePersonaFastRecords,
  personaPairs,
  personaFastPairFor,
} from "@/server/online/personas/fast";
import { MatchSession } from "@/lib/sim/online";
import { starterMatchSetup } from "@/lib/sim/cards";

const NOW = Date.UTC(2026, 11, 22, 12, 0, 0);

const concedePlayer: PersonaPlayer = {
  name: "test-concede",
  choose(input) {
    return (
      input.legal.find((intent) => intent.type === "concede") ?? {
        type: "concede",
        seat: input.seat,
      }
    );
  },
};

describe("#1317 persona fast mode", () => {
  it("cycles all persona pairs and swaps seats on odd cycles", () => {
    const personas = PERSONAS.slice(0, 3);
    const pairs = personaPairs(personas);
    expect(pairs).toHaveLength(3);
    expect(pairs.map(([a, b]) => `${a.id}:${b.id}`)).toEqual([
      `${personas[0]!.id}:${personas[1]!.id}`,
      `${personas[0]!.id}:${personas[2]!.id}`,
      `${personas[1]!.id}:${personas[2]!.id}`,
    ]);
    const first = personaFastPairFor(personas, 0)!;
    const second = personaFastPairFor(personas, 3)!;
    expect(first.map((persona) => persona.id)).toEqual([personas[0]!.id, personas[1]!.id]);
    expect(second.map((persona) => persona.id)).toEqual([personas[1]!.id, personas[0]!.id]);
    expect(personaFastPairFor([], 0)).toBeNull();
  });

  it("keeps the persona player pluggable while surrender stays outside it", () => {
    const setup = starterMatchSetup(7);
    const session = MatchSession.fromConfig(
      { ...setup.config, setup: "interactive" },
      setup.defs,
      {
        p1: { legend: "a", champion: "b", mainDeck: [], runes: [], battlefields: [] },
        p2: { legend: "a", champion: "b", mainDeck: [], runes: [], battlefields: [] },
      },
      { matchId: "plug" },
    );
    const state = session.state;
    const persona = PERSONAS[0]!;
    let called = false;
    const player: PersonaPlayer = {
      name: "custom",
      choose(input) {
        called = true;
        expect(input.seat).toBe("p1");
        return input.legal.find((intent) => intent.type !== "concede")!;
      },
    };
    const input = buildPersonaInput(state, "p1", setup.defs, persona, { matchId: "plug" });
    const chosen = choosePersonaIntent(input, persona, "plug", player);
    expect(called).toBe(true);
    expect(input.legal).toContainEqual(chosen);

    const lost = {
      ...input,
      view: {
        ...input.view,
        status: { kind: "playing" as const },
        turn: { ...input.view.turn, turnPlayer: "p1" as const },
        players: {
          ...input.view.players,
          p1: { ...input.view.players.p1, points: 3 },
          p2: { ...input.view.players.p2, points: 7 },
        },
      },
    };
    called = false;
    const surrendering = { ...persona, surrenderChance: 1 };
    expect(choosePersonaIntent(lost, surrendering, "lost", player)).toEqual({
      type: "concede",
      seat: "p1",
    });
    expect(called).toBe(false);
  });

  it("plays a real heuristic fast match (bounded) without errors", () => {
    const outcome = playPersonaFastMatch({
      p1: PERSONAS[0]!,
      p2: PERSONAS[1]!,
      matchId: "fast-bounded",
      seed: 42,
      maxSteps: 6,
    });
    expect(outcome.error).toBeNull();
    expect(outcome.steps).toBeLessThanOrEqual(6);
    expect(outcome.finished).toBe(false);
    expect(outcome.winner).toBeNull();
  });

  it("runs deterministic batches and records matches with the same persona mark", async () => {
    const options = {
      personas: PERSONAS.slice(0, 4),
      games: 4,
      seed: 11,
      mode: "casual" as const,
      now: NOW,
      player: concedePlayer,
    };
    const first = await runPersonaFastBatch(options);
    const second = await runPersonaFastBatch(options);
    expect(first.finished).toBe(4);
    expect(first.unfinished).toBe(0);
    expect(first.errors).toBe(0);
    expect(
      first.records.map((record) => [
        record.matchId,
        record.winnerSeat,
        record.p1.id,
        record.p2.id,
      ]),
    ).toEqual(
      second.records.map((record) => [
        record.matchId,
        record.winnerSeat,
        record.p1.id,
        record.p2.id,
      ]),
    );
    for (const record of first.records) {
      expect(record.p1.id).not.toBe(record.p2.id);
      expect(record.winnerSeat).toBe("p2");
      expect(record.history).not.toBeNull();
      expect(record.history).toMatchObject({
        mode: "casual",
        p1AccountId: null,
        p2AccountId: null,
        p1PersonaId: record.p1.id,
        p2PersonaId: record.p2.id,
        winnerAccountId: null,
        season: seasonFor(NOW),
      });
    }

    const summary = summarizePersonaFastRecords(first.records, options.personas);
    expect(summary.games).toBe(4);
    expect(summary.finished).toBe(4);
    const byPersona = new Map(summary.personas.map((row) => [row.personaId, row]));
    expect(byPersona.get(PERSONAS[0]!.id)).toMatchObject({ games: 3, wins: 0, losses: 3 });
    expect(byPersona.get(PERSONAS[3]!.id)).toMatchObject({ games: 1, wins: 1, losses: 0 });
    const byDeck = new Map(summary.decks.map((row) => [row.deckId, row]));
    expect(byDeck.get("kennen-heart-of-the-tempest")).toMatchObject({
      games: 1,
      wins: 0,
      losses: 1,
      mirrorGames: 3,
    });
    expect(byDeck.get("sett-the-boss")).toMatchObject({
      games: 1,
      wins: 1,
      losses: 0,
    });

    const store = new MemoryOnlineStore({ now: () => NOW });
    for (const record of first.records) {
      await recordPersonaFastMatch(store, record, personaRankedId);
    }
    expect(await store.listMatchHistory()).toHaveLength(4);
    for (const record of first.records) {
      expect(await store.getMatchHistory(record.matchId)).toMatchObject({
        p1PersonaId: record.p1.id,
        p2PersonaId: record.p2.id,
        p1AccountId: null,
        p2AccountId: null,
      });
    }
    // Recording the same matches again is idempotent.
    for (const record of first.records) {
      await recordPersonaFastMatch(store, record, personaRankedId);
    }
    expect(await store.listMatchHistory()).toHaveLength(4);
  });

  it("records Ranked fast batches into the same Elo path once per match", async () => {
    const store = new MemoryOnlineStore({ now: () => NOW });
    const personas = PERSONAS.slice(0, 2);
    const result = await runPersonaFastBatch({
      personas,
      games: 2,
      seed: 3,
      mode: "ranked",
      now: NOW,
      player: concedePlayer,
    });
    for (const record of result.records) {
      await recordPersonaFastMatch(store, record, personaRankedId);
    }
    const season = seasonFor(NOW);
    const rankedMatches = await store.listRankedMatches({ season });
    expect(rankedMatches).toHaveLength(2);
    const p1Profile = await store.getRankedProfile(PERSONA_RANKED_IDS[personas[0]!.id]!, season);
    const p2Profile = await store.getRankedProfile(PERSONA_RANKED_IDS[personas[1]!.id]!, season);
    // With two personas the second game swaps seats; both win once as p1.
    expect(p1Profile).toMatchObject({ games: 2, wins: 1, losses: 1 });
    expect(p2Profile).toMatchObject({ games: 2, wins: 1, losses: 1 });
    for (const record of result.records) {
      await recordPersonaFastMatch(store, record, personaRankedId);
    }
    expect(await store.listRankedMatches({ season })).toHaveLength(2);
    expect(await store.getRankedProfile(PERSONA_RANKED_IDS[personas[0]!.id]!, season)).toEqual(
      p1Profile,
    );
  });

  it("shards the batch by global start index with identical results", async () => {
    const base = {
      personas: PERSONAS.slice(0, 4),
      seed: 5,
      mode: "casual" as const,
      now: NOW,
      player: concedePlayer,
    };
    const all = await runPersonaFastBatch({ ...base, games: 4 });
    const first = await runPersonaFastBatch({ ...base, games: 2, startIndex: 0 });
    const second = await runPersonaFastBatch({ ...base, games: 2, startIndex: 2 });
    const merged = [...first.records, ...second.records];
    expect(
      merged.map((record) => [
        record.index,
        record.matchId,
        record.p1.id,
        record.p2.id,
        record.winnerSeat,
      ]),
    ).toEqual(
      all.records.map((record) => [
        record.index,
        record.matchId,
        record.p1.id,
        record.p2.id,
        record.winnerSeat,
      ]),
    );
    const summaryAll = summarizePersonaFastRecords(all.records, base.personas);
    const summaryMerged = summarizePersonaFastRecords(merged, base.personas);
    expect(summaryMerged.personas).toEqual(summaryAll.personas);
    expect(summaryMerged.decks).toEqual(summaryAll.decks);
  });

  it("pairs Ranked accounts by the persona ranked_id map", () => {
    for (const persona of PERSONAS) {
      const rankedId = personaRankedId(persona.id);
      expect(rankedId).toBe(PERSONA_RANKED_IDS[persona.id]);
      expect(rankedId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    }
  });
});
