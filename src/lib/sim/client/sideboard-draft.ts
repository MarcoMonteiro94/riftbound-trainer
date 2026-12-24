/**
 * Rascunho do sideboard entre os jogos de uma série (#1488).
 *
 * Puro, sem UI: as cartas andam uma a uma entre o Main Deck e o sideboard, a
 * conta pode ficar errada no meio, e as trocas 1 por 1 que o servidor aplica só
 * são derivadas quando a conta fecha. `list` é sempre a lista do jogo anterior,
 * a base dessas trocas.
 */

import {
  applySideboard,
  type DeckList,
  type DeckListEntry,
  type SideboardChanges,
  type SideboardResult,
  type SideboardSwap,
} from "@/lib/sim/cards";

export type Zone = "main" | "sideboard";

/** O deck como está na tela. A cópia do Chosen Champion tem o próprio lugar. */
export interface SideboardDraft {
  readonly champion: string;
  readonly main: Readonly<Record<string, number>>;
  readonly sideboard: Readonly<Record<string, number>>;
}

export interface DraftCounts {
  /** Com a cópia do Chosen Champion. */
  readonly main: number;
  readonly mainTarget: number;
  readonly sideboard: number;
  readonly sideboardTarget: number;
}

const countsOf = (entries: readonly DeckListEntry[] | undefined): Record<string, number> => {
  const counts: Record<string, number> = {};
  for (const { name, count } of entries ?? []) counts[name] = (counts[name] ?? 0) + count;
  return counts;
};

const total = (counts: Readonly<Record<string, number>>): number =>
  Object.values(counts).reduce((sum, count) => sum + count, 0);

export function draftOf(list: DeckList): SideboardDraft {
  return {
    champion: list.champion,
    main: countsOf(list.mainDeck),
    sideboard: countsOf(list.sideboard),
  };
}

const otherZone = (zone: Zone): Zone => (zone === "main" ? "sideboard" : "main");

const add = (counts: Readonly<Record<string, number>>, name: string, delta: number) => ({
  ...counts,
  [name]: (counts[name] ?? 0) + delta,
});

/** Uma cópia de `name` passa de `from` para o outro lado. Sem cópia, nada muda. */
export function moveCard(draft: SideboardDraft, name: string, from: Zone): SideboardDraft {
  if ((draft[from][name] ?? 0) < 1) return draft;
  const to = otherZone(from);
  return { ...draft, [from]: add(draft[from], name, -1), [to]: add(draft[to], name, 1) };
}

/**
 * `name` passa a ser o Chosen Champion, saindo do sideboard quando há cópia lá;
 * o anterior fica no lugar de onde o novo veio, então a conta não muda.
 */
export function chooseChampion(draft: SideboardDraft, name: string): SideboardDraft {
  if (name === draft.champion) return draft;
  const from: Zone = (draft.sideboard[name] ?? 0) > 0 ? "sideboard" : "main";
  if ((draft[from][name] ?? 0) < 1) return draft;
  return {
    ...draft,
    champion: name,
    [from]: add(add(draft[from], name, -1), draft.champion, 1),
  };
}

/** Todo nome da lista que as regras aceitam como Chosen Champion. */
export function championChoices(list: DeckList): string[] {
  const main = new Set([list.champion, ...list.mainDeck.map((entry) => entry.name)]);
  const names = new Set([...main, ...(list.sideboard ?? []).map((entry) => entry.name)]);
  return [...names]
    .filter(
      (name) =>
        applySideboard(list, {
          champion: name,
          ...(main.has(name) ? {} : { swaps: [{ out: list.champion, in: name }] }),
        }).ok,
    )
    .sort();
}

export function draftCounts(list: DeckList, draft: SideboardDraft): DraftCounts {
  const base = draftOf(list);
  return {
    main: total(draft.main) + 1,
    mainTarget: total(base.main) + 1,
    sideboard: total(draft.sideboard),
    sideboardTarget: total(base.sideboard),
  };
}

const cards = (count: number) => (count === 1 ? "1 card" : `${count} cards`);

/** O que falta para a conta fechar; null quando o deck está completo. */
export function draftProblem(list: DeckList, draft: SideboardDraft): string | null {
  const { main, mainTarget } = draftCounts(list, draft);
  if (main === mainTarget) return null;
  return main > mainTarget
    ? `Take ${cards(main - mainTarget)} out`
    : `Add ${cards(mainTarget - main)}`;
}

const entriesOf = (counts: Readonly<Record<string, number>>): DeckListEntry[] =>
  Object.entries(counts)
    .filter(([, count]) => count > 0)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([name, count]) => ({ name, count }));

export function deckOf(list: DeckList, draft: SideboardDraft): DeckList {
  const sideboard = entriesOf(draft.sideboard);
  return {
    legend: list.legend,
    champion: draft.champion,
    mainDeck: entriesOf(draft.main),
    runes: list.runes,
    battlefields: list.battlefields,
    ...(sideboard.length > 0 ? { sideboard } : {}),
  };
}

/** Cópias a mais ou a menos de cada lado, em relação à lista. */
export function draftDeltas(
  list: DeckList,
  draft: SideboardDraft,
): Record<Zone, Record<string, number>> {
  const base = draftOf(list);
  const of = (zone: Zone) => {
    const deltas: Record<string, number> = {};
    for (const name of new Set([...Object.keys(base[zone]), ...Object.keys(draft[zone])])) {
      const delta = (draft[zone][name] ?? 0) - (base[zone][name] ?? 0);
      if (delta !== 0) deltas[name] = delta;
    }
    return deltas;
  };
  return { main: of("main"), sideboard: of("sideboard") };
}

export function sameDraft(a: SideboardDraft, b: SideboardDraft): boolean {
  const same = (zone: Zone) =>
    [...new Set([...Object.keys(a[zone]), ...Object.keys(b[zone])])].every(
      (name) => (a[zone][name] ?? 0) === (b[zone][name] ?? 0),
    );
  return a.champion === b.champion && same("main") && same("sideboard");
}

/**
 * O que vai no `seriesReady`: os nomes que perderam cópias no Main Deck saem, os
 * que ganharam entram, um por um. Só faz sentido com a conta certa.
 */
export function changesOf(list: DeckList, draft: SideboardDraft): SideboardChanges {
  const withChampion = (of: SideboardDraft) => add(of.main, of.champion, 1);
  const before = withChampion(draftOf(list));
  const after = withChampion(draft);
  const outs: string[] = [];
  const ins: string[] = [];
  for (const name of [...new Set([...Object.keys(before), ...Object.keys(after)])].sort()) {
    const delta = (after[name] ?? 0) - (before[name] ?? 0);
    for (let copy = 0; copy < Math.abs(delta); copy += 1) (delta > 0 ? ins : outs).push(name);
  }

  const swaps: SideboardSwap[] = [];
  const champion = draft.champion !== list.champion ? draft.champion : undefined;
  // O slot do champion primeiro: quem sai dele é quem entrou no lugar.
  const incoming = champion === undefined ? -1 : ins.indexOf(champion);
  const old = outs.indexOf(list.champion);
  if (incoming >= 0 && old >= 0) {
    swaps.push({ out: list.champion, in: ins[incoming]! });
    ins.splice(incoming, 1);
    outs.splice(old, 1);
  }
  outs.slice(0, ins.length).forEach((out, at) => swaps.push({ out, in: ins[at]! }));

  return { swaps, ...(champion === undefined ? {} : { champion }) };
}

/** Quantas cartas o jogador trocou, contando a troca de champion. */
export function swapCount(list: DeckList, draft: SideboardDraft): number {
  const { swaps = [], champion } = changesOf(list, draft);
  const inSwaps = swaps.some((swap) => swap.in === champion);
  return swaps.length + (champion !== undefined && !inSwaps ? 1 : 0);
}

/** A lista do próximo jogo, ou por que o rascunho ainda não pode ser enviado. */
export function draftResult(list: DeckList, draft: SideboardDraft): SideboardResult {
  const problem = draftProblem(list, draft);
  if (problem !== null) return { ok: false, reason: problem };
  return applySideboard(list, changesOf(list, draft));
}
