/**
 * As contas baratas que o servidor faz para as personas, sempre entre uma
 * partida e outra (#1318): ler a versão atual, contar a prática com o deck e
 * decidir a troca de deck. O aprendizado não roda aqui (`pnpm personas:learn`).
 *
 * Sem a migration 0017 (ou num store que não a implementa), a persona fica no
 * catálogo: versão 0, deck do catálogo, sem troca. Erros do store são
 * reportados e caem no mesmo caminho: uma partida nunca deixa de começar.
 */

import { seasonFor, type OnlineStore, type PersonaMatchSample } from "@/lib/sim/online";
import { findTournamentDeck } from "@/lib/sim/cards";
import {
  catalogVersion,
  currentVersion,
  decideDeckSwitch,
  nextVersion,
  PERSONA_HISTORY_LIMIT,
  personaErrorRate,
  PRACTICE_GAMES,
  summarizeDeckRecord,
  type Persona,
  type PersonaMatchProfile,
  type PersonaVersion,
} from "./personas";
import type { OnlineLogger } from "./log";

export interface PersonaProfilesHost {
  readonly store: OnlineStore;
  readonly now: () => number;
  readonly logger: OnlineLogger;
  readonly onError: (error: unknown) => void;
}

export class PersonaProfiles {
  constructor(private readonly host: PersonaProfilesHost) {}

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

  /**
   * O deck da próxima partida. Só quem está livre chega aqui (a escolha de
   * persona exclui quem está jogando), então a troca nunca acontece no meio de
   * uma partida.
   */
  async nextDeckId(persona: Persona): Promise<string> {
    const current = await this.versions(persona);
    if (current === null) return persona.tournamentDeckId;
    try {
      const samples = await this.recentMatches(persona);
      const season = seasonFor(this.host.now());
      const meta = (await this.host.store.legendResults?.(season)) ?? [];
      const decision = decideDeckSwitch({
        persona,
        currentDeckId: current.deckId,
        samples,
        meta,
      });
      if (decision === null) return current.deckId;
      const record = nextVersion(
        persona,
        current,
        { deckId: decision.deckId, reason: decision.reason },
        this.host.now(),
      );
      const saved = (await this.host.store.appendPersonaVersion?.(record)) ?? false;
      if (!saved) return current.deckId;
      this.host.logger.info("persona_deck_changed", {
        personaId: persona.id,
        version: record.version,
        fromDeckId: current.deckId,
        toDeckId: decision.deckId,
        reason: decision.reason,
      });
      return decision.deckId;
    } catch (error) {
      this.host.onError(error);
      return current.deckId;
    }
  }

  /** Pesos e erro com que a persona começa uma partida com `legend`. */
  async matchProfile(persona: Persona, legend: string): Promise<PersonaMatchProfile> {
    const version = (await this.versions(persona)) ?? catalogVersion(persona);
    const catalogLegend = findTournamentDeck(persona.tournamentDeckId)?.legend;
    // O deck do catálogo já é o treinado: só um deck diferente pede a conta.
    const practice =
      legend === catalogLegend
        ? PRACTICE_GAMES
        : summarizeDeckRecord(await this.recentMatches(persona), legend).games;
    return {
      version: version.version,
      weights: version.weights,
      errorRate: personaErrorRate(persona, practice),
    };
  }
}
