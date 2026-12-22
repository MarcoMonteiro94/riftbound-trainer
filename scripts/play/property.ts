/**
 * Núcleo puro dos testes de propriedade da UI (#782): RNG com seed, escolha ponderada da ação,
 * classificação dos botões e o encolhimento (ddmin) de uma sequência de ações que falha.
 * Sem Playwright aqui, para os testes unitários cobrirem sem navegador.
 */

/** mulberry32: RNG de 32 bits com seed, o mesmo em cada plataforma. */
export function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type ButtonKind = "chain" | "hand" | "confirm" | "decision" | "move" | "choose" | "other";

/** Um botão que o jogador poderia clicar agora. */
export interface Candidate {
  readonly name: string;
  readonly kind: ButtonKind;
}

const CHAIN = /^(End Turn|Pass|Resolve|Pass Focus)$/;
const CONFIRM = /^(Confirm play|Auto pay for |Hide card|Equip$|Confirm$)/;
const MOVE = /^Move /;
const CHOOSE = /^(Choose |Activate: )/;
const HAND = /^Select .*, playable/;
/** Botões que nunca entram no jogo aleatório (saem da partida, mexem em preferências ou só abrem painéis). */
const CHROME =
  "Concede|Leave|Setup|Menu|Log|Help|Undo|Redo|History|Close log|Copy log|Dismiss tip|Preview |Key events|Board |Exhaust |Abilities of|Cancel play$";
const IGNORED = new RegExp(`^(?:${CHROME}|Show )`);
const DECISION_IGNORED = new RegExp(`^(?:${CHROME})`);

/** Classifica um botão pelo nome acessível; `null` quando o jogo aleatório não o clica. */
export function classifyButton(name: string, inDecision: boolean): ButtonKind | null {
  if (CHAIN.test(name)) return "chain";
  if (inDecision) {
    // O diálogo do Decision carrega o botão Setup do painel (e controles fixos): abrir a
    // gaveta travava a partida inteira como se fosse opção de decisão (#1292).
    if (/^(Close|Cancel)$/.test(name) || DECISION_IGNORED.test(name)) return null;
    return "decision";
  }
  if (IGNORED.test(name)) return null;
  if (HAND.test(name)) return "hand";
  if (CONFIRM.test(name)) return "confirm";
  if (MOVE.test(name)) return "move";
  if (CHOOSE.test(name)) return "choose";
  if (/^(Yes|No|Cancel)$/.test(name)) return "decision";
  return null;
}

export type PlayMode = "random" | "greedy";

const WEIGHTS: Record<PlayMode, Record<ButtonKind, number>> = {
  random: { chain: 1, hand: 4, confirm: 5, decision: 6, move: 4, choose: 5, other: 1 },
  greedy: { chain: 0, hand: 8, confirm: 12, decision: 12, move: 6, choose: 12, other: 0 },
};

/**
 * Escolhe a próxima ação. `random` pondera por tipo (passar vale pouco, para a partida andar);
 * `greedy` só passa a vez quando não há mais nada a fazer ou a mesma ação já repetiu (o jogador
 * "robô" que joga tudo o que pode e depois encerra o turno).
 */
export function pickAction(
  candidates: readonly Candidate[],
  mode: PlayMode,
  rng: () => number,
  recent: readonly string[],
): Candidate | null {
  if (candidates.length === 0) return null;
  const repeated = (c: Candidate): boolean => recent.slice(-2).every((r) => r === c.name);
  const pool =
    mode === "greedy"
      ? candidates.filter((c) => c.kind !== "chain" && !(recent.length >= 2 && repeated(c)))
      : candidates;
  const chains = candidates.filter((c) => c.kind === "chain");
  const usable = pool.length > 0 ? pool : chains.length > 0 ? chains : candidates;
  const weights = usable.map((c) => (pool.length > 0 ? WEIGHTS[mode][c.kind] : 1));
  const total = weights.reduce((sum, w) => sum + w, 0);
  if (total <= 0) return usable[0] ?? null;
  let roll = rng() * total;
  for (let i = 0; i < usable.length; i++) {
    roll -= weights[i]!;
    if (roll < 0) return usable[i]!;
  }
  return usable[usable.length - 1]!;
}

export interface ShrinkLimits {
  /** Max calls of `fails` (each one is a match replayed in the browser). */
  readonly budget: number;
  /** Wall-clock cap for this shrink, in ms. Default: no time limit. */
  readonly timeMs?: number;
  /** Injectable clock for tests. */
  readonly now?: () => number;
}

/**
 * Encolhe `items` (ddmin simplificado): tenta tirar blocos cada vez menores e fica com o que
 * ainda faz `fails` dar true. `budget` limita as chamadas de `fails` (cada uma é uma partida
 * reproduzida no navegador) e `timeMs` limita o tempo total por violação, para a suíte terminar
 * todos os decks e viewports; ao estourar um dos dois, devolve a última sequência que falha.
 * A ordem dos itens que ficam é a original.
 */
export async function shrink<T>(
  items: readonly T[],
  fails: (candidate: readonly T[], deadline: number) => Promise<boolean>,
  limits: number | ShrinkLimits,
): Promise<T[]> {
  const {
    budget,
    timeMs = Number.POSITIVE_INFINITY,
    now = Date.now,
  } = typeof limits === "number" ? { budget: limits } : limits;
  const deadline = Number.isFinite(timeMs) ? now() + timeMs : Number.POSITIVE_INFINITY;
  const expired = () => now() >= deadline;
  let current = [...items];
  let calls = 0;
  let chunk = Math.max(1, Math.floor(current.length / 2));
  while (chunk >= 1 && current.length > 1 && calls < budget && !expired()) {
    let removed = false;
    for (let start = 0; start < current.length && calls < budget && !expired();) {
      const candidate = [...current.slice(0, start), ...current.slice(start + chunk)];
      if (candidate.length === 0) {
        start += chunk;
        continue;
      }
      calls++;
      if (await fails(candidate, deadline)) {
        current = candidate;
        removed = true;
      } else start += chunk;
    }
    if (!removed) chunk = Math.floor(chunk / 2);
    else chunk = Math.min(chunk, Math.max(1, Math.floor(current.length / 2)));
  }
  return current;
}

export interface Violation {
  readonly kind: string;
  readonly detail: string;
}

/** Texto cru que nunca deve aparecer na tela nem no log. */
export const RAW_TEXT =
  /\b(undefined|NaN)\b|\[object Object\]|\{\{|\}\}|\$\{|:rb_\w+:|\bnull\b|\b[a-z]+(?:[A-Z][a-z]+)+Id\b/;

/** Violações conhecidas (já viraram issue): não derrubam a suíte, mas aparecem como anotação. */
export interface KnownViolation {
  readonly kind: string;
  readonly detail?: RegExp;
  readonly issue: number;
}

export function matchKnown(
  violation: Violation,
  known: readonly KnownViolation[],
): KnownViolation | undefined {
  return known.find(
    (k) => k.kind === violation.kind && (k.detail === undefined || k.detail.test(violation.detail)),
  );
}
