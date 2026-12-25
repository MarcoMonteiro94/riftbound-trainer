/** Cenário comum dos testes de servidor das personas (#1318, #1356). */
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
  compatibleDecks,
  countPersonaDecks,
  decideDeckSwitch,
  DECK_SWITCH_MIN_GAMES,
  DEFAULT_PERSONA_SETTINGS,
  findPersona,
  heuristicPersonaPlayer,
  strengthOf,
  type Persona,
} from "@/server/online/personas";
import { QueueService } from "@/server/online/queue-service";
import { RoomManager, type RoomConnection } from "@/server/online/rooms";
import type { RoomManagerOptions } from "@/server/online/room-types";

export const V = 1 as const;
// Depois de `BOTS_IMPROVED_AT` (#1479): o histórico daqui conta para a troca.
export const NOON = Date.UTC(2027, 0, 12, 12, 0, 0);
/** Persona inquieta: troca quando perde e outra Legend compatível ganha mais. */
export const PERSONA: Persona = {
  ...findPersona("IoniaOrBust")!,
  activeHours: { startHour: 0, endHour: 24 },
};
export const START_DECK = findTournamentDeck(PERSONA.tournamentDeckId)!;
/** Com esta seed a persona (p2) tem a primeira decisão da partida. */
export const PERSONA_STARTS_SEED = 1;

export class TestConnection implements RoomConnection {
  readonly accountId: string;
  constructor(readonly id = "alice") {
    this.accountId = `account-${id}`;
  }
  readonly messages: ServerMessage[] = [];
  send(message: ServerMessage): void {
    this.messages.push(message);
  }
  close(): void {}
}

/** Store de um banco sem a migration 0017. */
export class NoVersionsStore extends MemoryOnlineStore {
  appended = 0;
  override async listPersonaVersions(): Promise<PersonaVersionRecord[]> {
    return null as unknown as PersonaVersionRecord[];
  }
  override async appendPersonaVersion(): Promise<boolean> {
    this.appended += 1;
    return false;
  }
}

/** Store que segura a leitura das versões quando o teste pede. */
export class SlowStore extends MemoryOnlineStore {
  hold: (() => Promise<void>) | null = null;
  override async listPersonaVersions(personaId: string): Promise<PersonaVersionRecord[]> {
    await this.hold?.();
    return super.listPersonaVersions(personaId);
  }
}

let historyId = 0;

function meta(legend: string): DeckMeta {
  return { source: "custom", deckId: null, name: "d", legend, champion: "c" };
}

export async function record(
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
export async function seedMeta(
  store: MemoryOnlineStore,
  strong: string,
  weak: string,
): Promise<void> {
  for (let i = 0; i < 30; i += 1) {
    await record(store, { p1Legend: strong, p2Legend: weak, winner: i < 27 ? "p1" : "p2" });
  }
}

/** Derrotas suficientes para o sorteio decidir pela troca; devolve a Legend nova. */
export async function seedLosingStreak(store: MemoryOnlineStore): Promise<string> {
  // Contra pessoa a persona só troca para um deck que não seja mais fraco na tabela (#1501).
  const home = strengthOf(PERSONA.id, START_DECK.id);
  const strong = compatibleDecks(PERSONA.styleId).find(
    (deck) => deck.id !== START_DECK.id && strengthOf(PERSONA.id, deck.id) >= home,
  )!;
  await seedMeta(store, strong.legend, START_DECK.legend);
  const legendResults = await store.legendResults(seasonFor(NOON));
  for (let games = DECK_SWITCH_MIN_GAMES; games < 80; games += 1) {
    // Os mesmos horários que `record` vai gravar: a partida mais nova entra no sorteio.
    const newest = NOON - 100_000_000 + (historyId + games) * 1_000;
    const samples = Array.from({ length: games }, (_, i) => ({
      legend: START_DECK.legend,
      won: false,
      finishedAt: newest - i * 1_000,
    }));
    const decision = decideDeckSwitch({
      since: 0,
      deckCounts: countPersonaDecks({}),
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

export function harness(
  store: MemoryOnlineStore,
  onPersonaAction: () => void = () => {},
  options: Partial<RoomManagerOptions> & {
    readonly tables?: number;
    readonly personaCatalog?: readonly Persona[];
  } = {},
) {
  const { personaCatalog, ...managerOptions } = options;
  const logs: { readonly event: string; readonly fields: Record<string, unknown> }[] = [];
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
    personaPlayer: heuristicPersonaPlayer,
    onPersonaAction,
    ...managerOptions,
    logger: managerOptions.logger ?? {
      info: (event, fields) => logs.push({ event, fields: fields ?? {} }),
      warn: (event, fields) => logs.push({ event, fields: fields ?? {} }),
      error: (event, fields) => logs.push({ event, fields: fields ?? {} }),
    },
    persona: {
      ...DEFAULT_PERSONA_SETTINGS,
      enabled: true,
      tables: options.tables ?? 0,
      waitMinMs: 0,
      waitMaxMs: 0,
      turnTimeScale: 0.001,
      rematchRefuseRate: 0,
    },
  });
  const queue = new QueueService(manager.runtime, {
    now: () => now,
    schedule,
    personaRandom: () => 0.5,
    personaCatalog: personaCatalog ?? [PERSONA],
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
  /** Dispara o que já venceu sem esperar o trabalho terminar. */
  function fireDue(): void {
    for (const item of schedules.filter((entry) => !entry.cancelled && entry.at <= now)) {
      item.cancelled = true;
      item.callback();
    }
  }
  async function join(who: RoomConnection = connection, name = "Alice"): Promise<void> {
    await manager.handleMessage(who, {
      type: "queue",
      v: V,
      action: "join",
      name,
      deck: { kind: "starter", id: "annie" },
      mode: "casual",
    });
  }
  async function play() {
    await join();
    await advance(0);
    const room = [...manager.runtime.roomsByCode.values()].at(-1)!;
    return room;
  }
  return {
    manager,
    connection,
    queue,
    schedules,
    logs,
    now: () => now,
    advance,
    play,
    join,
    fireDue,
  };
}
