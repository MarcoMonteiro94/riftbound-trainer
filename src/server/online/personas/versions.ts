/**
 * Versões das personas (#1318): pesos e deck, com data, motivo e a versão
 * anterior. A versão 0 é o catálogo (nunca é gravada); cada mudança grava uma
 * versão nova, e voltar para a anterior é gravar uma cópia dela.
 *
 * Puro: o relógio (`now`) entra como argumento.
 */

import type { PersonaVersionRecord } from "@/lib/sim/online";
import { findTournamentDeck } from "@/lib/sim/cards";
import type { Persona } from "./catalog";
import { baselineWeights, clampWeights, isCompatibleDeck, type PersonaWeights } from "./style";

export interface PersonaVersion {
  readonly personaId: string;
  readonly version: number;
  readonly weights: PersonaWeights;
  readonly deckId: string;
  readonly reason: string;
  readonly previousVersion: number;
  readonly createdAt: number;
}

export const PERSONA_REASON_MAX = 400;

/** A versão 0: o que o catálogo diz, sem nada aprendido. */
export function catalogVersion(persona: Persona): PersonaVersion {
  return {
    personaId: persona.id,
    version: 0,
    weights: baselineWeights(persona.styleId),
    deckId: persona.tournamentDeckId,
    reason: "catalog",
    previousVersion: 0,
    createdAt: 0,
  };
}

/** O deck gravado, se for de torneio e compatível; senão o do catálogo. */
export function usableDeckId(persona: Persona, deckId: string | undefined): string {
  return deckId !== undefined &&
    deckId !== persona.formerDeckId &&
    findTournamentDeck(deckId) !== undefined &&
    isCompatibleDeck(persona.styleId, deckId)
    ? deckId
    : persona.tournamentDeckId;
}

/**
 * Uma linha gravada como a persona pode usar: pesos sempre dentro da faixa do
 * estilo e deck só da lista de torneio compatível (senão o do catálogo).
 */
export function usableVersion(persona: Persona, record: PersonaVersionRecord): PersonaVersion {
  return {
    personaId: persona.id,
    version: record.version,
    weights: clampWeights(persona.styleId, record.weights),
    deckId: usableDeckId(persona, record.deckId),
    reason: record.reason,
    previousVersion: record.previousVersion,
    createdAt: record.createdAt,
  };
}

function latestRecord(
  persona: Persona,
  records: readonly PersonaVersionRecord[],
): PersonaVersionRecord | undefined {
  let latest: PersonaVersionRecord | undefined;
  for (const record of records) {
    if (record.personaId !== persona.id) continue;
    if (latest === undefined || record.version > latest.version) latest = record;
  }
  return latest;
}

/** A versão que a persona joga agora: a última gravada ou o catálogo. */
export function currentVersion(
  persona: Persona,
  records: readonly PersonaVersionRecord[],
): PersonaVersion {
  const latest = latestRecord(persona, records);
  return latest === undefined ? catalogVersion(persona) : usableVersion(persona, latest);
}

export interface VersionChange {
  readonly weights?: PersonaWeights;
  readonly deckId?: string;
  readonly reason: string;
}

/** A próxima versão: muda pesos e/ou deck, sempre dentro do estilo. */
export function nextVersion(
  persona: Persona,
  current: PersonaVersion,
  change: VersionChange,
  now: number,
): PersonaVersionRecord {
  const deckId = change.deckId ?? current.deckId;
  if (findTournamentDeck(deckId) === undefined || !isCompatibleDeck(persona.styleId, deckId)) {
    throw new Error(`Deck ${deckId} does not fit the ${persona.styleId} style`);
  }
  return {
    personaId: persona.id,
    version: current.version + 1,
    weights: clampWeights(persona.styleId, change.weights ?? current.weights),
    deckId,
    reason: change.reason.slice(0, PERSONA_REASON_MAX),
    previousVersion: current.version,
    createdAt: now,
  };
}

/**
 * Volta para a versão anterior: grava uma cópia dela como versão nova. A
 * "anterior" da cópia é a anterior da original, então repetir a volta anda
 * para trás no histórico. `null` quando não há para onde voltar.
 */
export function rollbackVersion(
  persona: Persona,
  records: readonly PersonaVersionRecord[],
  now: number,
): PersonaVersionRecord | null {
  const latest = latestRecord(persona, records);
  if (latest === undefined) return null;
  const targetNumber = latest.previousVersion;
  let restored: PersonaVersion = catalogVersion(persona);
  if (targetNumber > 0) {
    const stored = records.find((r) => r.personaId === persona.id && r.version === targetNumber);
    if (stored === undefined) return null;
    restored = usableVersion(persona, stored);
  }
  return {
    personaId: persona.id,
    version: latest.version + 1,
    weights: restored.weights,
    deckId: restored.deckId,
    reason: `rollback to version ${targetNumber}`,
    previousVersion: restored.previousVersion,
    createdAt: now,
  };
}
