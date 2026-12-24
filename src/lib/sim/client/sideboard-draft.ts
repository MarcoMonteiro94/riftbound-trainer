/**
 * Rascunho das trocas do sideboard entre os jogos de uma série (#1488).
 *
 * Puro, sem UI: a tela escolhe a carta que entra e a que sai, desfaz, limpa e
 * troca o Chosen Champion; a validação é a do `applySideboard`. `list` é sempre
 * a lista do jogo anterior, a base das trocas que o servidor aplica.
 *
 * As trocas são sempre 1 por 1 e não se encadeiam (só sai o que já estava no
 * Main Deck, só entra o que já estava no sideboard), então qualquer uma pode ser
 * desfeita sozinha.
 */

import {
  applySideboard,
  type DeckList,
  type DeckListEntry,
  type SideboardChanges,
  type SideboardResult,
} from "@/lib/sim/cards";

export interface DraftSwap {
  readonly out: string;
  readonly in: string;
  /** A troca do próprio slot do Chosen Champion: `in` passa a ser o champion. */
  readonly champion?: true;
}

export interface SideboardDraft {
  readonly swaps: readonly DraftSwap[];
  /** Champion escolhido entre cartas que já estão (ou entraram) no Main Deck. */
  readonly champion?: string;
}

export type DraftOutcome =
  | { readonly ok: true; readonly draft: SideboardDraft }
  | { readonly ok: false; readonly reason: string };

/** Cópias que ainda podem sair do Main Deck (fora o champion) e entrar do sideboard. */
export interface CardsLeft {
  readonly main: Readonly<Record<string, number>>;
  readonly sideboard: Readonly<Record<string, number>>;
}

export const EMPTY_SIDEBOARD_DRAFT: SideboardDraft = { swaps: [] };

const countsOf = (entries: readonly DeckListEntry[] | undefined): Map<string, number> => {
  const counts = new Map<string, number>();
  for (const { name, count } of entries ?? []) counts.set(name, (counts.get(name) ?? 0) + count);
  return counts;
};

const bump = (counts: Map<string, number>, name: string, delta: number) =>
  counts.set(name, (counts.get(name) ?? 0) + delta);

/** O Main Deck com a cópia do Chosen Champion. */
function mainCounts(list: DeckList): Map<string, number> {
  const counts = countsOf(list.mainDeck);
  bump(counts, list.champion, 1);
  return counts;
}

export function draftChampion(list: DeckList, draft: SideboardDraft): string {
  return draft.swaps.find((swap) => swap.champion)?.in ?? draft.champion ?? list.champion;
}

/** Cópias de `name` no Main Deck depois das trocas. */
function copiesInMain(list: DeckList, draft: SideboardDraft, name: string): number {
  let copies = mainCounts(list).get(name) ?? 0;
  for (const swap of draft.swaps) {
    if (swap.out === name) copies -= 1;
    if (swap.in === name) copies += 1;
  }
  return copies;
}

export function cardsLeft(list: DeckList, draft: SideboardDraft): CardsLeft {
  const champion = draftChampion(list, draft);
  const taken = (name: string) => draft.swaps.filter((swap) => swap.out === name).length;
  const brought = (name: string) => draft.swaps.filter((swap) => swap.in === name).length;
  const main = [...mainCounts(list)].map(([name, count]) => {
    // Uma cópia do champion fica reservada; a que entrou numa troca também serve.
    const free = copiesInMain(list, draft, name) - (name === champion ? 1 : 0);
    return [name, Math.max(0, Math.min(count - taken(name), free))] as const;
  });
  const sideboard = [...countsOf(list.sideboard)].map(
    ([name, count]) => [name, count - brought(name)] as const,
  );
  return { main: Object.fromEntries(main), sideboard: Object.fromEntries(sideboard) };
}

/** O que vai no `seriesReady`. */
export function changesOf(list: DeckList, draft: SideboardDraft): SideboardChanges {
  const champion = draftChampion(list, draft);
  return {
    swaps: draft.swaps.map((swap) => ({ out: swap.out, in: swap.in })),
    ...(champion !== list.champion ? { champion } : {}),
  };
}

/** A lista do próximo jogo, ou por que o rascunho ainda não pode ser enviado. */
export function draftResult(list: DeckList, draft: SideboardDraft): SideboardResult {
  return applySideboard(list, changesOf(list, draft));
}

function accept(list: DeckList, draft: SideboardDraft): DraftOutcome {
  const result = draftResult(list, draft);
  return result.ok ? { ok: true, draft } : { ok: false, reason: result.reason };
}

const refused = (reason: string): DraftOutcome => ({ ok: false, reason });

export function addSwap(
  list: DeckList,
  draft: SideboardDraft,
  out: string,
  incoming: string,
): DraftOutcome {
  const taken = draft.swaps.filter((swap) => swap.out === out).length;
  if ((mainCounts(list).get(out) ?? 0) - taken < 1)
    return refused(`Can't swap out ${out}: it is not in the Main Deck.`);
  const brought = draft.swaps.filter((swap) => swap.in === incoming).length;
  if ((countsOf(list.sideboard).get(incoming) ?? 0) - brought < 1)
    return refused(`Can't swap in ${incoming}: it is not in the Sideboard.`);
  return accept(list, { ...draft, swaps: [...draft.swaps, { out, in: incoming }] });
}

/** Sem a escolha de champion: nem a troca do slot, nem o nome escolhido. */
const withoutChampion = (draft: SideboardDraft): SideboardDraft => ({
  swaps: draft.swaps.filter((swap) => !swap.champion),
});

export function setChampion(list: DeckList, draft: SideboardDraft, name: string): DraftOutcome {
  const plain = withoutChampion(draft);
  const swappedOut = refused(`${list.champion} was swapped out: undo that swap first.`);
  if (copiesInMain(list, plain, name) > 0)
    return accept(list, name === list.champion ? plain : { ...plain, champion: name });
  if (name === list.champion) return swappedOut;
  const brought = plain.swaps.filter((swap) => swap.in === name).length;
  if ((countsOf(list.sideboard).get(name) ?? 0) - brought < 1)
    return refused(`${name} is not in the Main Deck, so it cannot be the Chosen Champion.`);
  if (copiesInMain(list, plain, list.champion) < 1) return swappedOut;
  const swap: DraftSwap = { out: list.champion, in: name, champion: true };
  return accept(list, { swaps: [...plain.swaps, swap] });
}

/** Todo nome do Main Deck ou do sideboard que `setChampion` aceita agora. */
export function championChoices(list: DeckList, draft: SideboardDraft): string[] {
  const names = new Set([...mainCounts(list).keys(), ...countsOf(list.sideboard).keys()]);
  return [...names].filter((name) => setChampion(list, draft, name).ok).sort();
}

/** Desfaz uma troca. O champion que dependia dela volta ao de `list`. */
export function undoSwap(list: DeckList, draft: SideboardDraft, index: number): SideboardDraft {
  if (draft.swaps[index] === undefined) return draft;
  const swaps = draft.swaps.filter((_, at) => at !== index);
  const champion = draft.champion;
  const keeps = champion !== undefined && copiesInMain(list, { swaps }, champion) > 0;
  return keeps ? { swaps, champion } : { swaps };
}

/**
 * O rascunho que leva de `list` a `next`, para quem reconecta depois de enviar:
 * o servidor só guarda a lista resultante, não os pares escolhidos.
 */
export function draftFrom(list: DeckList, next: DeckList): SideboardDraft {
  const delta = mainCounts(next);
  for (const [name, count] of mainCounts(list)) bump(delta, name, -count);
  const outs: string[] = [];
  const ins: string[] = [];
  for (const [name, count] of [...delta].sort(([a], [b]) => (a < b ? -1 : 1))) {
    for (let copy = 0; copy < Math.abs(count); copy += 1) (count > 0 ? ins : outs).push(name);
  }

  const swaps: DraftSwap[] = [];
  const champion = next.champion;
  const slot = ins.indexOf(champion);
  const old = outs.indexOf(list.champion);
  if (champion !== list.champion && slot >= 0 && old >= 0) {
    swaps.push({ out: list.champion, in: champion, champion: true });
    ins.splice(slot, 1);
    outs.splice(old, 1);
  }
  outs.forEach((out, at) => swaps.push({ out, in: ins[at]! }));

  const named = champion !== list.champion && !swaps.some((swap) => swap.champion);
  return named ? { swaps, champion } : { swaps };
}
