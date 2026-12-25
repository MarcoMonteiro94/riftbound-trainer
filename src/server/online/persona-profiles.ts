/**
 * As contas baratas que o servidor faz para as personas, sempre entre uma
 * partida e outra (#1318): ler a versão atual, contar a prática com o deck e
 * decidir a troca de deck. O aprendizado não roda aqui (`pnpm personas:learn`).
 *
 * São idas ao banco, então quem chama faz isso fora das filas do servidor,
 * antes de começar a partida, e há um limite total (#1356): estourou, a
 * persona joga com o catálogo. Enquanto isso ela fica reservada.
 *
 * Sem a migration 0017 (ou num store que não a implementa), a persona fica no
 * catálogo: versão 0, deck do catálogo, sem troca. Erros do store são
 * reportados e caem no mesmo caminho: uma partida nunca deixa de começar.
 */

import { seasonFor, type OnlineStore, type PersonaMatchSample } from "@/lib/sim/online";
import { findTournamentDeck } from "@/lib/sim/cards";
import {
  BOTS_IMPROVED_AT,
  catalogProfile,
  catalogVersion,
  countPersonaDecks,
  currentVersion,
  decideDeckSwitch,
  DECK_SWITCH_MIN_GAMES,
  PERSONAS,
  nextVersion,
  PERSONA_HISTORY_LIMIT,
  personaErrorRate,
  PRACTICE_GAMES,
  summarizeDeckRecord,
  strengthOf,
  summarizeJudgedRecord,
  usableDeckId,
  type DeckCounts,
  type Persona,
  type PersonaMatchProfile,
  type PersonaVersion,
} from "./personas";
import type { OnlineLogger } from "./log";
import type { RoomScheduler } from "./room-types";

/** Limite total das leituras de uma persona antes de uma partida (#1356). */
export const PERSONA_PREPARE_TIMEOUT_MS = 1_500;

export interface PersonaProfilesHost {
  readonly store: OnlineStore;
  readonly now: () => number;
  readonly schedule: RoomScheduler;
  readonly logger: OnlineLogger;
  readonly onError: (error: unknown) => void;
}

/** Com que deck e perfil a persona entra na próxima partida. */
export interface PersonaPreparation {
  readonly deckId: string;
  readonly profile: PersonaMatchProfile;
}

export class PersonaProfiles {
  private readonly reservations: string[] = [];
  /** Últimos nicks lidos com sucesso (#1467). */
  private nicks: ReadonlyMap<string, string> = new Map();
  /**
   * Fila das trocas de deck (#1479): contar, decidir e gravar uma persona de
   * cada vez, para duas preparações não furarem o limite por deck. O servidor é
   * um processo só.
   */
  private deckQueue: Promise<unknown> = Promise.resolve();

  constructor(private readonly host: PersonaProfilesHost) {}

  /**
   * Segura a persona enquanto a partida dela está sendo preparada; devolve a
   * liberação.
   */
  reserve(personaId: string): () => void {
    this.reservations.push(personaId);
    let held = true;
    return () => {
      if (!held) return;
      held = false;
      this.reservations.splice(this.reservations.indexOf(personaId), 1);
    };
  }

  reservedIds(): ReadonlySet<string> {
    return new Set(this.reservations);
  }

  /** Nick da última leitura que deu certo; `null` se nunca houve uma. */
  nickOf(personaId: string): string | null {
    return this.nicks.get(personaId) ?? null;
  }

  /** Falhou: os nicks já lidos continuam valendo. */
  private async refreshNicks(): Promise<void> {
    try {
      const rows = await this.host.store.listPersonaNicks?.();
      if (rows) this.nicks = new Map(Object.entries(rows));
    } catch (error) {
      this.host.onError(error);
    }
  }

  /** `work` ou, passado o limite ou em erro, `fallback`. */
  withTimeout<T>(
    personaId: string,
    work: (expired: () => boolean) => Promise<T>,
    fallback: () => T,
  ): Promise<T> {
    return new Promise((resolve) => {
      let done = false;
      const finish = (value: () => T): void => {
        if (done) return;
        done = true;
        timer.cancel();
        resolve(value());
      };
      const timer = this.host.schedule(() => {
        this.host.logger.warn("persona_profile_timeout", { personaId });
        finish(fallback);
      }, PERSONA_PREPARE_TIMEOUT_MS);
      work(() => done).then(
        (value) => finish(() => value),
        (error: unknown) => {
          this.host.onError(error);
          finish(fallback);
        },
      );
    });
  }

  /** Versões gravadas, ou `null` sem a tabela/erro. */
  private async versions(persona: Persona): Promise<PersonaVersion | null> {
    try {
      const records = await this.host.store.listPersonaVersions?.(persona.id);
      return records === null || records === undefined ? null : currentVersion(persona, records);
    } catch (error) {
      this.host.onError(error);
      return null;
    }
  }

  private async recentMatches(persona: Persona): Promise<readonly PersonaMatchSample[]> {
    try {
      return (
        (await this.host.store.personaRecentMatches?.(persona.id, PERSONA_HISTORY_LIMIT)) ?? []
      );
    } catch (error) {
      this.host.onError(error);
      return [];
    }
  }

  private profileOf(
    persona: Persona,
    version: PersonaVersion,
    legend: string,
    samples: readonly PersonaMatchSample[],
  ): PersonaMatchProfile {
    // O deck do catálogo já é o treinado: só um deck diferente pede a conta.
    const practice =
      legend === findTournamentDeck(persona.tournamentDeckId)?.legend
        ? PRACTICE_GAMES
        : summarizeDeckRecord(samples, legend).games;
    return {
      version: version.version,
      weights: version.weights,
      errorRate: personaErrorRate(persona, practice),
    };
  }

  private inDeckQueue<T>(task: () => Promise<T>): Promise<T> {
    const turn = this.deckQueue.then(task);
    this.deckQueue = turn.catch(() => {});
    return turn;
  }

  /**
   * Personas por deck, numa consulta só; `null` sem a contagem ou passado o
   * prazo: uma leitura presa não pode segurar a fila.
   */
  private deckCounts(): Promise<DeckCounts | null> {
    const read = this.host.store.latestPersonaDecks?.();
    if (read === undefined) return Promise.resolve(null);
    return new Promise((resolve, reject) => {
      const timer = this.host.schedule(() => resolve(null), PERSONA_PREPARE_TIMEOUT_MS);
      read.then(
        (latest) => {
          timer.cancel();
          resolve(latest === null ? null : countPersonaDecks(latest));
        },
        (error: unknown) => {
          timer.cancel();
          reject(error);
        },
      );
    });
  }

  /**
   * A versão com o deck da próxima partida. As Estatísticas só são lidas quando
   * a troca é possível (partidas seguidas suficientes com o deck atual), e a
   * contagem por deck quando há troca ou volta a decidir.
   */
  private async switchDeck(
    persona: Persona,
    current: PersonaVersion,
    samples: readonly PersonaMatchSample[],
    expired: () => boolean,
    againstPerson: boolean,
  ): Promise<PersonaVersion> {
    const legend = findTournamentDeck(current.deckId)?.legend;
    if (legend === undefined) return current;
    const judged = summarizeJudgedRecord(samples, legend, BOTS_IMPROVED_AT);
    const canSwitch = judged.streak >= DECK_SWITCH_MIN_GAMES;
    if (!canSwitch && current.deckId === persona.tournamentDeckId) return current;
    try {
      const season = seasonFor(this.host.now());
      const meta = canSwitch
        ? ((await this.host.store.legendResults?.(season, BOTS_IMPROVED_AT)) ?? [])
        : [];
      return await this.inDeckQueue(async () => {
        if (expired()) return current;
        const deckCounts = await this.deckCounts();
        if (deckCounts === null) return current;
        const decision = decideDeckSwitch({
          persona,
          currentDeckId: current.deckId,
          samples,
          meta,
          deckCounts,
          since: BOTS_IMPROVED_AT,
        });
        // Fora do prazo a partida já começou sem a troca: nada é gravado.
        if (decision === null || expired()) return current;
        // Quem vai enfrentar uma pessoa foi sorteada pelo deck (#1501): só troca para um
        // que não seja mais fraco.
        const weaker =
          strengthOf(persona.id, decision.deckId) < strengthOf(persona.id, current.deckId);
        if (againstPerson && weaker) return current;
        const record = nextVersion(
          persona,
          current,
          { deckId: decision.deckId, reason: decision.reason },
          this.host.now(),
        );
        const saved = (await this.host.store.appendPersonaVersion?.(record)) ?? false;
        if (!saved) return current;
        this.host.logger.info("persona_deck_changed", {
          personaId: persona.id,
          version: record.version,
          fromDeckId: current.deckId,
          toDeckId: decision.deckId,
          reason: decision.reason,
        });
        return record;
      });
    } catch (error) {
      this.host.onError(error);
      return current;
    }
  }

  /**
   * O deck que cada persona joga hoje (#1501), numa consulta só; sem a contagem ou passado o
   * prazo, o do catálogo.
   */
  async currentDecks(): Promise<Readonly<Record<string, string>>> {
    const catalog = Object.fromEntries(PERSONAS.map((p) => [p.id, p.tournamentDeckId]));
    return this.withTimeout(
      "decks",
      async () => {
        const latest = (await this.host.store.latestPersonaDecks?.()) ?? {};
        return Object.fromEntries(
          PERSONAS.map((p) => [p.id, usableDeckId(p, latest[p.id])]),
        ) as Record<string, string>;
      },
      () => catalog,
    );
  }

  /**
   * Deck e perfil da próxima partida. Só quem está livre chega aqui (a escolha
   * de persona exclui quem está jogando ou reservado), então a troca nunca
   * acontece no meio de uma partida.
   */
  prepare(persona: Persona, againstPerson = false): Promise<PersonaPreparation> {
    const catalog = (): PersonaPreparation => ({
      deckId: persona.tournamentDeckId,
      profile: catalogProfile(persona),
    });
    const preparationOf = (
      version: PersonaVersion,
      samples: readonly PersonaMatchSample[],
    ): PersonaPreparation => {
      const legend = findTournamentDeck(version.deckId)?.legend ?? "";
      return {
        deckId: version.deckId,
        profile: this.profileOf(persona, version, legend, samples),
      };
    };
    // Lida a versão gravada, a demora na troca não devolve a persona ao catálogo.
    let fallback = catalog;
    return this.withTimeout(
      persona.id,
      async (expired) => {
        const [stored, samples] = await Promise.all([
          this.versions(persona),
          this.recentMatches(persona),
          this.refreshNicks(),
        ]);
        if (stored === null) return preparationOf(catalogVersion(persona), samples);
        fallback = () => preparationOf(stored, samples);
        const version = await this.switchDeck(persona, stored, samples, expired, againstPerson);
        return preparationOf(version, samples);
      },
      () => fallback(),
    );
  }

  /**
   * Perfil de uma partida cujo deck já está definido (Rematch), com a prática
   * acumulada; `previous` vale se o banco não responder a tempo.
   */
  profileFor(
    persona: Persona,
    legend: string,
    previous: PersonaMatchProfile = catalogProfile(persona),
  ): Promise<PersonaMatchProfile> {
    return this.withTimeout(
      persona.id,
      async () => {
        const [stored, samples] = await Promise.all([
          this.versions(persona),
          this.recentMatches(persona),
          this.refreshNicks(),
        ]);
        return this.profileOf(persona, stored ?? catalogVersion(persona), legend, samples);
      },
      () => previous,
    );
  }
}
