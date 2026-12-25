/**
 * Troca do sideboard da persona entre os jogos de uma melhor de 3 (#1514).
 * Os planos foram escolhidos e confirmados por medição pareada
 * (`tools/sideboard-measure.ts`), um por deck da persona e Legend do
 * oponente. Só a Legend pública do oponente entra na decisão, e qualquer
 * dúvida (lista mudada, confronto sem plano, plano inválido) é "sem troca".
 */

import { z } from "zod";
import {
  applySideboard,
  TOURNAMENT_DECKS,
  type DeckList,
  type DeckListEntry,
  type SideboardSwap,
} from "@/lib/sim/cards";
import data from "./data/sideboard-plans.json";

const planSchema = z.object({
  deckId: z.string(),
  opponentDeckId: z.string(),
  /** Nome do pacote medido, para rastrear na ferramenta. */
  plan: z.string(),
  swaps: z.array(z.object({ out: z.string(), in: z.string() })).min(1),
});

export type SideboardPlan = z.infer<typeof planSchema>;

const tableSchema = z.object({ version: z.literal(1), plans: z.array(planSchema) });

const parsed = tableSchema.safeParse(data);
export const SIDEBOARD_PLANS: readonly SideboardPlan[] = parsed.success ? parsed.data.plans : [];

const contents = (list: DeckList): string => {
  const sorted = (entries: readonly DeckListEntry[] = []) =>
    entries.map(({ name, count }) => `${count} ${name}`).sort();
  return JSON.stringify([
    list.legend,
    list.champion,
    sorted(list.mainDeck),
    sorted(list.runes),
    [...list.battlefields].sort(),
    sorted(list.sideboard),
  ]);
};

/**
 * As trocas para o próximo jogo. `current` é a lista do jogo anterior: depois
 * de trocada ela difere da registrada e segue assim até a série acabar.
 */
export function personaSideboardSwaps(
  {
    registered,
    current,
    opponentLegend,
  }: {
    readonly registered: DeckList;
    readonly current: DeckList;
    readonly opponentLegend: string;
  },
  plans: readonly SideboardPlan[] = SIDEBOARD_PLANS,
): readonly SideboardSwap[] {
  const own = TOURNAMENT_DECKS.find((deck) => deck.legend === registered.legend);
  const opponent = TOURNAMENT_DECKS.find((deck) => deck.legend === opponentLegend);
  if (own === undefined || opponent === undefined) return [];
  // Os planos foram medidos sobre a lista do torneio, e só ela.
  if (contents(registered) !== contents(own) || contents(current) !== contents(registered)) {
    return [];
  }
  const plan = plans.find(
    (entry) => entry.deckId === own.id && entry.opponentDeckId === opponent.id,
  );
  if (plan === undefined || !applySideboard(current, plan.swaps).ok) return [];
  return plan.swaps;
}
