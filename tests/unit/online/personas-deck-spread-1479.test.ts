/**
 * #1479: as personas voltam a se espalhar pelos 8 decks. A troca só conta os
 * resultados depois da última melhoria dos bots, cada deck fica com 2 a 5
 * personas e quem saiu volta ao deck do catálogo.
 */
import { describe, expect, it } from "vitest";
import { TOURNAMENT_DECKS, findTournamentDeck } from "@/lib/sim/cards";
import {
  MemoryOnlineStore,
  seasonFor,
  type LegendResult,
  type PersonaMatchSample,
} from "@/lib/sim/online";
import { PERSONA_PREPARE_TIMEOUT_MS, PersonaProfiles } from "@/server/online/persona-profiles";
import {
  BOTS_IMPROVED_AT,
  catalogVersion,
  countPersonaDecks,
  decideDeckSwitch,
  DECK_MAX_PERSONAS,
  DECK_MIN_PERSONAS,
  findPersona,
  nextVersion,
  PERSONAS,
  type Persona,
} from "@/server/online/personas";
import { NOON, record } from "./personas-server-support";

const deckId = (name: string): string =>
  TOURNAMENT_DECKS.find((deck) => deck.legend.startsWith(name))!.id;
const legendOf = (id: string): string => findTournamentDeck(id)!.legend;

const KENNEN = deckId("Kennen");
const SETT = deckId("Sett");
const AZIR = deckId("Azir");
const NASUS = deckId("Nasus");
const FIORA = deckId("Fiora");

const persona = (id: string): Persona => findPersona(id)!;
/** Sem fidelidade e perdendo tudo, o sorteio sempre aceita a troca. */
const restless = (id: string): Persona => ({ ...persona(id), loyalty: 0 });

function losses(legend: string, n: number, newest: number): PersonaMatchSample[] {
  return Array.from({ length: n }, (_, i) => ({
    legend,
    won: false,
    finishedAt: newest - i * 1_000,
  }));
}

const winning = (name: string): LegendResult => ({
  legend: legendOf(deckId(name)),
  games: 40,
  wins: 36,
});

/** Contagem com o número pedido em cada deck; o resto com 3. */
function counts(overrides: Record<string, number> = {}): Map<string, number> {
  return new Map(TOURNAMENT_DECKS.map((deck) => [deck.id, overrides[deck.id] ?? 3]));
}

describe("#1479 só conta depois da última melhoria", () => {
  it("usa a data da última melhoria dos bots em produção", () => {
    expect(BOTS_IMPROVED_AT).toBe(Date.parse("2026-12-25T01:41:00Z"));
  });

  const base = {
    persona: restless("Zapz1n"),
    currentDeckId: AZIR,
    meta: [winning("Sett")],
    deckCounts: counts(),
    since: BOTS_IMPROVED_AT,
  };

  it("resultados de antes da data não mudam a decisão; os de depois mudam", () => {
    const azir = legendOf(AZIR);
    const before = losses(azir, 60, BOTS_IMPROVED_AT - 1);
    expect(decideDeckSwitch({ ...base, samples: before })).toBeNull();
    const few = losses(azir, 11, BOTS_IMPROVED_AT + 60_000);
    expect(decideDeckSwitch({ ...base, samples: [...few, ...before] })).toBeNull();
    const enough = losses(azir, 12, BOTS_IMPROVED_AT + 60_000);
    expect(decideDeckSwitch({ ...base, samples: [...enough, ...before] })).toMatchObject({
      deckId: SETT,
      reason: `deck change: won 0 of 12 with ${azir}; ${legendOf(SETT)} is winning 90% of games`,
    });
  });

  it("as vitórias por Legend ignoram as partidas de antes da data", async () => {
    const store = new MemoryOnlineStore({ now: () => NOON });
    await record(store, { p1Legend: "A", p2Legend: "B", winner: "p1" });
    const season = seasonFor(NOON);
    expect(await store.legendResults(season)).toHaveLength(2);
    expect(await store.legendResults(season, NOON)).toEqual([]);
  });
});

describe("#1479 limites por deck", () => {
  const azir = legendOf(AZIR);
  const base = {
    persona: restless("Zapz1n"),
    currentDeckId: AZIR,
    samples: losses(azir, 20, NOON),
    meta: [winning("Sett")],
    since: BOTS_IMPROVED_AT,
  };

  it("um deck com 5 ou mais não é candidato", () => {
    const full = counts({ [SETT]: DECK_MAX_PERSONAS });
    expect(decideDeckSwitch({ ...base, deckCounts: full })).toBeNull();
    const room = counts({ [SETT]: DECK_MAX_PERSONAS - 1 });
    expect(decideDeckSwitch({ ...base, deckCounts: room })?.deckId).toBe(SETT);
  });

  it("ninguém sai de um deck que ficaria com menos de 2", () => {
    const low = counts({ [AZIR]: DECK_MIN_PERSONAS });
    expect(decideDeckSwitch({ ...base, deckCounts: low })).toBeNull();
  });
});

describe("#1479 volta ao deck do catálogo", () => {
  // Zapz1n começa em Azir e está em Sett, sem nenhuma partida para julgar.
  const base = {
    persona: persona("Zapz1n"),
    currentDeckId: SETT,
    samples: [],
    meta: [],
    since: BOTS_IMPROVED_AT,
  };

  it("volta quando o deck de origem está com menos de 2", () => {
    expect(
      decideDeckSwitch({ ...base, deckCounts: counts({ [SETT]: 4, [AZIR]: 1 }) }),
    ).toMatchObject({
      deckId: AZIR,
      reason: `deck change: back to ${legendOf(AZIR)}, which had fewer than 2 personas`,
    });
  });

  it("volta quando o deck atual passou de 5 e o de origem tem vaga", () => {
    expect(
      decideDeckSwitch({ ...base, deckCounts: counts({ [SETT]: 6, [AZIR]: 4 }) }),
    ).toMatchObject({
      deckId: AZIR,
      reason: `deck change: back to ${legendOf(AZIR)}, ${legendOf(SETT)} had more than 5 personas`,
    });
    expect(decideDeckSwitch({ ...base, deckCounts: counts({ [SETT]: 6, [AZIR]: 5 }) })).toBeNull();
    expect(decideDeckSwitch({ ...base, deckCounts: counts({ [SETT]: 5, [AZIR]: 4 }) })).toBeNull();
  });

  it("não volta se o deck atual ficaria com menos de 2", () => {
    expect(decideDeckSwitch({ ...base, deckCounts: counts({ [SETT]: 2, [AZIR]: 0 }) })).toBeNull();
  });

  it("conta a última versão gravada e, sem versão, o catálogo", () => {
    const found = countPersonaDecks({ Zapz1n: SETT, kuroz7: "not-a-deck" });
    expect(found.get(SETT)).toBe(4);
    expect(found.get(AZIR)).toBe(2);
    expect(found.get(KENNEN)).toBe(3);
  });
});

/**
 * A distribuição da issue (11 Sett, 8 Kennen, 4 Fiora, 1 Nasus), com os
 * estilos: os 4 gamblers só cabem em Fiora e os 7 rushers em Kennen; sobra
 * escolher o saver de Kennen e a persona de Nasus, e o teste passa por todos.
 */
function issueDistributions(): Record<string, string>[] {
  const of = (style: string) => PERSONAS.filter((p) => p.styleId === style).map((p) => p.id);
  const savers = of("saver");
  const rest = [...of("holder"), ...savers];
  return savers.flatMap((onKennen) =>
    rest
      .filter((id) => id !== onKennen)
      .map((onNasus) =>
        Object.fromEntries([
          ...of("gambler").map((id) => [id, FIORA]),
          ...of("rusher").map((id) => [id, KENNEN]),
          ...rest.map((id) => [id, SETT]),
          [onKennen, KENNEN],
          [onNasus, NASUS],
        ]),
      ),
  );
}

function shuffled<T>(items: readonly T[], seed: number): T[] {
  const out = [...items];
  let state = seed;
  for (let i = out.length - 1; i > 0; i -= 1) {
    state = (state * 48_271) % 2_147_483_647;
    const j = state % (i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

describe("#1479 da distribuição da issue até 2–5 por deck", () => {
  it("toda ordem de entrada em salas termina espalhada e para de voltar", () => {
    const distributions = issueDistributions();
    const bad: string[] = [];
    for (const [index, start] of distributions.entries()) {
      const first = countPersonaDecks(start);
      expect([SETT, KENNEN, FIORA, NASUS].map((id) => first.get(id))).toEqual([11, 8, 4, 1]);
      for (let order = 0; order < 40; order += 1) {
        const decks = { ...start };
        const queue = shuffled(PERSONAS, index * 100 + order + 1);
        let moved = true;
        let rounds = 0;
        while (moved && rounds < 10) {
          moved = false;
          rounds += 1;
          for (const who of queue) {
            const decision = decideDeckSwitch({
              persona: who,
              currentDeckId: decks[who.id]!,
              samples: [],
              meta: [],
              deckCounts: countPersonaDecks(decks),
              since: BOTS_IMPROVED_AT,
            });
            if (decision === null) continue;
            decks[who.id] = decision.deckId;
            moved = true;
          }
        }
        const spread = [...countPersonaDecks(decks)];
        // #1524: a Vex tem uma persona só no catálogo e a Diana ficou com duas: a Diana
        // que está fora pode não ter como voltar (o deck atual dela ficaria com 1).
        const floor = (deckId: string): number =>
          deckId === "vex-gloomist" || deckId === "diana-scorn-of-the-moon" ? 1 : 2;
        if (moved || spread.some(([deckId, n]) => n < floor(deckId) || n > 5)) {
          bad.push(`distribution ${index}, order ${order}: ${spread.join(",")}`);
        }
      }
    }
    expect(bad).toEqual([]);
  }, 30_000);
});

/** Relógio à mão: os prazos só vencem quando o teste manda. */
function profiles(store: MemoryOnlineStore) {
  const timers: { callback: () => void; cancelled: boolean }[] = [];
  const errors: unknown[] = [];
  const host = new PersonaProfiles({
    store,
    now: () => NOON,
    schedule: (callback) => {
      const timer = { callback, cancelled: false };
      timers.push(timer);
      return {
        cancel: () => {
          timer.cancelled = true;
        },
      };
    },
    logger: { info: () => {}, warn: () => {}, error: () => {} },
    onError: (error) => errors.push(error),
  });
  const expire = (): void => {
    for (const timer of timers.splice(0)) if (!timer.cancelled) timer.callback();
  };
  return { host, errors, expire };
}

/** Grava uma versão 1 com o deck de cada persona. */
async function place(store: MemoryOnlineStore, decks: Record<string, string>): Promise<void> {
  for (const [id, deck] of Object.entries(decks)) {
    const who = persona(id);
    await store.appendPersonaVersion(
      nextVersion(who, catalogVersion(who), { deckId: deck, reason: "test" }, 0),
    );
  }
}

/** Fiora com 3, duas delas de decks com 1 persona só. */
const CROWDED_FIORA = {
  BorrowedTide: FIORA,
  IoniaOrBust: FIORA,
  TempoBlade: SETT,
  riposte_gg: SETT,
  SandCastle: KENNEN,
  BladeCadence: KENNEN,
};

const turns = async (): Promise<void> => {
  for (let i = 0; i < 20; i += 1) await new Promise<void>((resolve) => setTimeout(resolve, 0));
};

async function spreadOf(store: MemoryOnlineStore): Promise<ReadonlyMap<string, number>> {
  return countPersonaDecks((await store.latestPersonaDecks())!);
}

describe("#1479 no servidor", () => {
  it("duas preparações ao mesmo tempo não deixam um deck com menos de 2", async () => {
    const store = new MemoryOnlineStore({ now: () => NOON });
    await place(store, CROWDED_FIORA);
    const { host } = profiles(store);
    const prepared = await Promise.all([
      host.prepare(persona("BorrowedTide")),
      host.prepare(persona("IoniaOrBust")),
    ]);
    expect((await spreadOf(store)).get(FIORA)).toBe(DECK_MIN_PERSONAS);
    expect(prepared.filter((entry) => entry.deckId !== FIORA)).toHaveLength(1);
  });

  it("duas preparações ao mesmo tempo não passam do limite de 5", async () => {
    const store = new MemoryOnlineStore({ now: () => NOON });
    await place(store, { flickerfox: SETT });
    for (let i = 0; i < 30; i += 1) {
      await record(store, { p1Legend: legendOf(SETT), p2Legend: "other", winner: "p1" });
    }
    const movers = [restless("Zapz1n"), restless("Nyxtral")];
    for (const who of movers) {
      for (let i = 0; i < 12; i += 1) {
        await record(store, {
          p1Legend: "other",
          p2Legend: legendOf(who.tournamentDeckId),
          winner: "p1",
          p2PersonaId: who.id,
        });
      }
    }
    const { host } = profiles(store);
    await Promise.all(movers.map((who) => host.prepare(who)));
    expect((await spreadOf(store)).get(SETT)).toBe(DECK_MAX_PERSONAS);
  });

  it("leitura presa: joga com o deck que já tinha, nada grava e não trava a próxima", async () => {
    let hang = true;
    const store = new (class extends MemoryOnlineStore {
      override latestPersonaDecks() {
        if (!hang) return super.latestPersonaDecks();
        hang = false;
        return new Promise<never>(() => {});
      }
    })({ now: () => NOON });
    await place(store, CROWDED_FIORA);
    const { host, expire } = profiles(store);
    const stuck = host.prepare(persona("BorrowedTide"));
    await turns();
    const behind = host.prepare(persona("IoniaOrBust"));
    await turns();
    expire();
    expect((await stuck).deckId).toBe(FIORA);
    expect((await behind).deckId).toBe(FIORA);
    expect(await store.listPersonaVersions("BorrowedTide")).toHaveLength(1);
    expect(await store.listPersonaVersions("IoniaOrBust")).toHaveLength(1);
    await turns();
    const next = await host.prepare(persona("IoniaOrBust"));
    expect(next.deckId).toBe(persona("IoniaOrBust").tournamentDeckId);
  });

  it("falha na leitura: joga com o deck que já tinha e nada grava", async () => {
    const store = new (class extends MemoryOnlineStore {
      override latestPersonaDecks(): Promise<never> {
        return Promise.reject(new Error("database unavailable"));
      }
    })({ now: () => NOON });
    await place(store, CROWDED_FIORA);
    const { host, errors } = profiles(store);
    expect((await host.prepare(persona("BorrowedTide"))).deckId).toBe(FIORA);
    expect(await store.listPersonaVersions("BorrowedTide")).toHaveLength(1);
    expect(errors).toHaveLength(1);
  });

  it("o prazo de uma preparação é de 1,5 s", () => {
    expect(PERSONA_PREPARE_TIMEOUT_MS).toBe(1_500);
  });
});
