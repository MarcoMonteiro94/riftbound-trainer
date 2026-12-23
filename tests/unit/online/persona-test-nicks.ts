/** Nicks de teste para o store em memória: nunca iguais ao id da persona. */

import { PERSONA_IDS } from "@/server/online/personas";

export const TEST_NICKS: Readonly<Record<string, string>> = Object.fromEntries(
  PERSONA_IDS.map((id, index) => [id, `Tester${index + 1}`]),
);

export const testNick = (personaId: string): string => TEST_NICKS[personaId]!;
