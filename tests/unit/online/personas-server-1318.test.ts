/**
 * #1318 no servidor: o perfil é lido no começo de cada partida, o deck só troca
 * entre partidas, e sem a migration 0017 tudo segue no catálogo.
 */
import { describe, expect, it } from "vitest";
import { MemoryOnlineStore } from "@/lib/sim/online";
import {
  baselineWeights,
  isCompatibleDeck,
  personaErrorRate,
  personaSkillErrorRate,
} from "@/server/online/personas";
import { TEST_NICKS } from "./persona-test-nicks";
import {
  harness,
  NoVersionsStore,
  NOON,
  PERSONA,
  record,
  seedLosingStreak,
  seedMeta,
  SlowStore,
  START_DECK,
  V,
} from "./personas-server-support";

describe("#1318 deck e perfil no servidor", () => {
  it("troca antes da partida, grava a versão e não troca durante nem no rematch", async () => {
    const store = new MemoryOnlineStore({ personaNicks: TEST_NICKS, now: () => NOON });
    const newLegend = await seedLosingStreak(store);
    const { manager, connection, play, advance } = harness(store);
    const room = await play();

    expect(room.resolvedDecks.p2!.summary.legend).toBe(newLegend);
    const versions = await store.listPersonaVersions(PERSONA.id);
    expect(versions).toHaveLength(1);
    expect(versions[0]).toMatchObject({ version: 1, previousVersion: 0 });
    expect(versions[0]!.reason).toMatch(/^deck change: /);
    expect(isCompatibleDeck(PERSONA.styleId, versions[0]!.deckId)).toBe(true);
    // Deck novo: versão atual e o erro de quem nunca jogou com ele.
    const profile = room.seats.p2!.personaProfile!;
    expect(profile).toEqual({
      version: 1,
      weights: baselineWeights(PERSONA.styleId),
      errorRate: personaErrorRate(PERSONA, 0),
    });
    expect(room.record.seats.p2!.personaProfile).toEqual(profile);

    // Resultados e Estatísticas mudam no meio da partida: nada muda nela.
    await seedMeta(store, START_DECK.legend, newLegend);
    for (let i = 0; i < 40; i += 1) {
      await record(store, {
        p1Legend: START_DECK.legend,
        p2Legend: newLegend,
        winner: "p1",
        p2PersonaId: PERSONA.id,
      });
    }
    await advance(200);
    expect(room.status).toBe("playing");
    expect(room.resolvedDecks.p2!.summary.legend).toBe(newLegend);
    expect(room.seats.p2!.personaProfile).toEqual(profile);
    expect(await store.listPersonaVersions(PERSONA.id)).toHaveLength(1);

    // Rematch: mesmo deck; o perfil é lido de novo com a prática acumulada.
    const oldMatchId = room.session!.matchId;
    await manager.handleMessage(connection, {
      type: "intent",
      v: V,
      intentId: "concede",
      expectedSeq: room.session!.seq,
      intent: { type: "concede", seat: "p1" },
    });
    expect(room.status).toBe("finished");
    await manager.handleMessage(connection, { type: "rematch", v: V });
    await advance(10_000);
    expect(room.session!.matchId).not.toBe(oldMatchId);
    expect(room.resolvedDecks.p2!.summary.legend).toBe(newLegend);
    expect(await store.listPersonaVersions(PERSONA.id)).toHaveLength(1);
    expect(room.seats.p2!.personaProfile!.errorRate).toBe(personaSkillErrorRate(PERSONA));

    // Nada do perfil vai para o cliente.
    const wire = JSON.stringify(connection.messages);
    for (const secret of ["personaProfile", "errorRate", "personaId", "unusedEnergy"]) {
      expect(wire).not.toContain(secret);
    }
  });

  it("sem a migration 0017 joga com o catálogo, sem trocar nem gravar", async () => {
    const store = new NoVersionsStore({ personaNicks: TEST_NICKS, now: () => NOON });
    await seedLosingStreak(store);
    const { play, advance } = harness(store);
    const room = await play();
    expect(room.resolvedDecks.p2!.summary.legend).toBe(START_DECK.legend);
    expect(room.seats.p2!.personaProfile).toEqual({
      version: 0,
      weights: baselineWeights(PERSONA.styleId),
      errorRate: personaSkillErrorRate(PERSONA),
    });
    expect(store.appended).toBe(0);
    await advance(500);
    expect(room.session!.seq).toBeGreaterThan(0);
  });

  it("não abre sala quando a pessoa sai enquanto o perfil era lido", async () => {
    const store = new SlowStore({ personaNicks: TEST_NICKS, now: () => NOON });
    let moves = 0;
    const { manager, connection, advance, join, fireDue } = harness(store, () => {
      moves += 1;
    });
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let reading = false;
    store.hold = () => {
      reading = true;
      return gate;
    };
    await join();
    fireDue();
    for (let i = 0; i < 100 && !reading; i += 1) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
    expect(reading).toBe(true);
    await manager.handleMessage(connection, { type: "queue", v: V, action: "cancel" });
    release();
    await manager.drain();
    await advance(30_000);
    expect(manager.runtime.roomsByCode.size).toBe(0);
    expect(moves).toBe(0);
  });
});
