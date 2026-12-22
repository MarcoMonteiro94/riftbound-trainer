/**
 * #1318 no servidor: o perfil é lido no começo de cada partida, o deck só troca
 * entre partidas, e sem a migration 0017 tudo segue no catálogo.
 */
import { describe, expect, it } from "vitest";
import { findTournamentDeck } from "@/lib/sim/cards";
import {
  MemoryOnlineStore,
  seasonFor,
  type DeckMeta,
  type MatchHistoryInput,
  type PersonaVersionRecord,
  type ServerMessage,
} from "@/lib/sim/online";
import {
  baselineWeights,
  compatibleDecks,
  decideDeckSwitch,
  DECK_SWITCH_MIN_GAMES,
  DEFAULT_PERSONA_SETTINGS,
  findPersona,
  heuristicPersonaPlayer,
  isCompatibleDeck,
  personaErrorRate,
  personaSkillErrorRate,
  type Persona,
} from "@/server/online/personas";
import { QueueService } from "@/server/online/queue-service";
import { RoomManager, type RoomConnection } from "@/server/online/rooms";

const V = 1 as const;
const NOON = Date.UTC(2026, 11, 22, 12, 0, 0);
/** Persona inquieta: troca quando perde e outra Legend compatível ganha mais. */
const PERSONA: Persona = {
  ...findPersona("IoniaOrBust")!,
  activeHours: { startHour: 0, endHour: 24 },
};
const START_DECK = findTournamentDeck(PERSONA.tournamentDeckId)!;

class TestConnection implements RoomConnection {
  readonly id = "alice";
  readonly accountId = "account-alice";
  readonly messages: ServerMessage[] = [];
  send(message: ServerMessage): void {
    this.messages.push(message);
  }
  close(): void {}
}

/** Store de um banco sem a migration 0017. */
class NoVersionsStore extends MemoryOnlineStore {
  appended = 0;
  override async listPersonaVersions(): Promise<PersonaVersionRecord[]> {
    return null as unknown as PersonaVersionRecord[];
  }
  override async appendPersonaVersion(): Promise<boolean> {
    this.appended += 1;
    return false;
  }
}

let historyId = 0;

function meta(legend: string): DeckMeta {
  return { source: "custom", deckId: null, name: "d", legend, champion: "c" };
}

async function record(
  store: MemoryOnlineStore,
  match: {
    readonly p1Legend: string;
    readonly p2Legend: string;
    readonly winner: "p1" | "p2";
    readonly p2PersonaId?: string;
  },
): Promise<void> {
  historyId += 1;
  const finishedAt = NOON - 100_000_000 + historyId * 1_000;
  const account = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const p2Account = match.p2PersonaId === undefined ? account(2) : null;
  const input: MatchHistoryInput = {
    matchId: account(1_000 + historyId),
    roomId: account(500_000 + historyId),
    rematchOf: null,
    mode: "casual",
    season: seasonFor(finishedAt),
    startedAt: finishedAt - 1_000,
    finishedAt,
    durationMs: 1_000,
    endReason: "victory",
    winnerSeat: match.winner,
    p1AccountId: account(1),
    p2AccountId: p2Account,
    ...(match.p2PersonaId === undefined ? {} : { p2PersonaId: match.p2PersonaId }),
    winnerAccountId: match.winner === "p1" ? account(1) : p2Account,
    p1Deck: meta(match.p1Legend),
    p2Deck: meta(match.p2Legend),
  };
  await store.recordMatchHistory(input);
}

/** As outras Legends compatíveis ganhando muito nas Estatísticas. */
async function seedMeta(store: MemoryOnlineStore, strong: string, weak: string): Promise<void> {
  for (let i = 0; i < 30; i += 1) {
    await record(store, { p1Legend: strong, p2Legend: weak, winner: i < 27 ? "p1" : "p2" });
  }
}

/** Derrotas suficientes para o sorteio decidir pela troca; devolve a Legend nova. */
async function seedLosingStreak(store: MemoryOnlineStore): Promise<string> {
  const strong = compatibleDecks(PERSONA.styleId).find((deck) => deck.id !== START_DECK.id)!;
  await seedMeta(store, strong.legend, START_DECK.legend);
  const legendResults = await store.legendResults(seasonFor(NOON));
  for (let games = DECK_SWITCH_MIN_GAMES; games < 80; games += 1) {
    const samples = Array.from({ length: games }, () => ({
      legend: START_DECK.legend,
      won: false,
      finishedAt: 0,
    }));
    const decision = decideDeckSwitch({
      persona: PERSONA,
      currentDeckId: START_DECK.id,
      samples,
      meta: legendResults,
    });
    if (decision === null) continue;
    for (let i = 0; i < games; i += 1) {
      await record(store, {
        p1Legend: strong.legend,
        p2Legend: START_DECK.legend,
        winner: "p1",
        p2PersonaId: PERSONA.id,
      });
    }
    return findTournamentDeck(decision.deckId)!.legend;
  }
  throw new Error("the persona never wanted to switch");
}

function harness(store: MemoryOnlineStore) {
  let now = NOON;
  let order = 0;
  const schedules: { at: number; order: number; callback: () => void; cancelled: boolean }[] = [];
  const schedule = (callback: () => void, ms: number) => {
    const item = { at: now + Math.max(0, ms), order: ++order, callback, cancelled: false };
    schedules.push(item);
    return {
      cancel() {
        item.cancelled = true;
      },
    };
  };
  const manager = new RoomManager({
    store,
    now: () => now,
    schedule,
    onError: (error) => {
      throw error;
    },
    sweepIntervalMs: 0,
    persona: {
      ...DEFAULT_PERSONA_SETTINGS,
      enabled: true,
      tables: 0,
      waitMinMs: 0,
      waitMaxMs: 0,
      turnTimeScale: 0.001,
      rematchRefuseRate: 0,
    },
    personaPlayer: heuristicPersonaPlayer,
  });
  new QueueService(manager.runtime, {
    now: () => now,
    schedule,
    personaRandom: () => 0.5,
    personaCatalog: [PERSONA],
  });
  async function advance(ms: number): Promise<void> {
    const target = now + ms;
    for (;;) {
      const next = schedules
        .filter((item) => !item.cancelled && item.at <= target)
        .sort((a, b) => a.at - b.at || a.order - b.order)[0];
      if (next === undefined) break;
      next.cancelled = true;
      now = next.at;
      next.callback();
      await manager.drain();
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      await manager.drain();
    }
    now = target;
    await manager.drain();
  }
  const connection = new TestConnection();
  async function play() {
    await manager.handleMessage(connection, {
      type: "queue",
      v: V,
      action: "join",
      name: "Alice",
      deck: { kind: "starter", id: "annie" },
      mode: "casual",
    });
    await advance(0);
    const room = [...manager.runtime.roomsByCode.values()].at(-1)!;
    return room;
  }
  return { manager, connection, advance, play };
}

describe("#1318 deck e perfil no servidor", () => {
  it("troca antes da partida, grava a versão e não troca durante nem no rematch", async () => {
    const store = new MemoryOnlineStore({ now: () => NOON });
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
    const store = new NoVersionsStore({ now: () => NOON });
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
});
