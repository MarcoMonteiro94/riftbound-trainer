/**
 * Determinização: de uma projeção (`projectState(state, seat)`) sorteia um
 * `GameState` completo e coerente com tudo o que o assento viu, para o bot
 * simular a partida (busca) sem conhecer a mão e o deck do oponente nem a
 * ordem do próprio deck.
 *
 * ## O pool
 *
 * `DeterminizePool` lista, por assento, as cartas que podem estar nas zonas
 * ocultas, uma entrada de `defId` por cópia:
 *
 * - `mainDeck`: a lista do Main Deck **mais a Chosen Champion** (103.3.b; no
 *   `GameConfig` ela fica fora de `mainDeck`, mas pode estar na Champion Zone
 *   ou no board, onde a projeção a mostra). `poolFromConfig` monta isso.
 * - `runeDeck`: as runas do Rune Deck.
 *
 * Do próprio assento o bot sabe o conteúdo (o pool é exato); do oponente, na
 * prática, é a lista conhecida; no online será o catálogo/meta (pool maior que
 * o deck real: sobram cartas, o que é permitido para o oponente).
 *
 * ## O que sai do pool
 *
 * Toda carta visível na projeção (trash, board, banishment, chain, Champion
 * Zone, cartas vistas em zonas ocultas via `seenBy`) sai do pool do seu dono,
 * uma cópia por instância. Tokens não contam (185). Legend e battlefield não
 * são do pool (ficam fora do deck). O que sobra é sorteado nos handles:
 *
 * - mão, deck e Facedown do oponente vêm do pool principal dele; cada Facedown
 *   vem de uma carta com Hidden (811);
 * - o pool do oponente é um palpite e pode errar (#1521): sem carta com Hidden
 *   para uma Facedown, sorteia de `hidden`; com menos cartas que as ocultas (um
 *   Main Deck maior que o palpite), repete a lista;
 * - o Main Deck do próprio assento é embaralhado: ele sabe o conteúdo, não a
 *   ordem; o Rune Deck, idem.
 *
 * ## Contrato
 *
 * - Puro: toda aleatoriedade vem do `rng` recebido; mesma seed → mesmo estado.
 * - `projectState(determinize(view, seat, …), seat)` é igual a `view`: o
 *   sorteio não muda nada que o bot vê. Para isso as cartas vistas em zonas
 *   ocultas voltam com `seenBy: [seat]`.
 * - `nextInstance` fica acima de todo id (`c`, `ch`, `tr`, `dl`, `dc`, `pv`)
 *   citado na projeção; o `rng` do estado é novo, sorteado do `rng` recebido.
 *
 * ## Limites (não recuperáveis da projeção)
 *
 * - `pendingDecision`: o `resume` é privado e vem vazio; um `decide` sobre uma
 *   decisão pendente não é steppável (o resto dos intents é).
 * - Intents do bot que citam ids reais ocultos dele (um `look`/`predict` do
 *   próprio Main Deck) não valem no estado sorteado: os ids são novos.
 * - `replacements` de script, `abilityUses` de cartas ocultas e
 *   `hiddenFinalizedCards` ficam de fora da projeção e não voltam.
 * - Sem inferência: o sorteio é uniforme sobre o que sobrou do pool.
 *
 * `defs` deve cobrir as cartas visíveis e toda carta que o sorteio escolher.
 */

import {
  HIDDEN_DEF_ID,
  SEATS,
  cardInstanceId,
  nextInt,
  nextUint32,
  seedRng,
  shuffle,
  type ActivatedAbility,
  type CardDefinitionMap,
  type CardInstance,
  type CardInstanceId,
  type ChainItem,
  type GameConfigInput,
  type GameState,
  type PendingTrigger,
  type RngState,
  type Seat,
  type TriggeredAbility,
} from "@/lib/sim/engine";

/** As cartas que um assento pode ter nas zonas ocultas, uma entrada por cópia. */
export interface SeatPool {
  /** Main Deck mais a Chosen Champion. */
  readonly mainDeck: readonly string[];
  readonly runeDeck: readonly string[];
  /** Cartas com Hidden para uma Facedown que o `mainDeck` de um palpite não cobre. */
  readonly hidden?: readonly string[];
}

export type DeterminizePool = Readonly<Record<Seat, SeatPool>>;

/** O pool exato de uma partida: o que um bot sabe do próprio deck. */
export function poolFromConfig(config: GameConfigInput): DeterminizePool {
  const pool = (seat: Seat): SeatPool => ({
    mainDeck: [config.players[seat].champion, ...config.players[seat].mainDeck],
    runeDeck: [...config.players[seat].runeDeck],
  });
  return { p1: pool("p1"), p2: pool("p2") };
}

/** A projeção e o pool não se encaixam (pool curto, carta sem definição...). */
export class DeterminizeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DeterminizeError";
  }
}

/** `?owner:zone:index`, com zone `mainDeck`, `runeDeck`, `hand` ou `facedown.<n>`. */
const HANDLE = /^\?(p[12]):(mainDeck|runeDeck|hand|facedown\.\d+):(\d+)$/;
/** Um handle dentro de um texto. */
const HANDLE_TOKEN = /\?p[12]:(?:mainDeck|runeDeck|hand|facedown\.\d+):\d+/g;
/** Ids derivados de `nextInstance` (`c`, `ch`, `tr`, `dl`, `dc`, `pv`). */
const COUNTER_ID = /(?<![A-Za-z0-9])(?:c|ch|tr|dl|dc|pv)(\d+)(?!\d)/g;

interface HandleInfo {
  readonly handle: CardInstanceId;
  readonly owner: Seat;
  readonly zone: string;
  readonly index: number;
  readonly entry: CardInstance;
}

function parseHandles(view: GameState): HandleInfo[] {
  const out: HandleInfo[] = [];
  for (const entry of Object.values(view.cards)) {
    if (entry.defId !== HIDDEN_DEF_ID) continue;
    const match = HANDLE.exec(entry.id);
    if (!match) throw new DeterminizeError(`Malformed handle ${entry.id}`);
    out.push({
      handle: entry.id,
      owner: match[1] as Seat,
      zone: match[2]!,
      index: Number(match[3]),
      entry,
    });
  }
  return out.sort((a, b) => a.index - b.index || (a.handle < b.handle ? -1 : 1));
}

/** Maior número entre os ids derivados de `nextInstance` citados em `value`. */
function maxCounter(value: unknown): number {
  let max = -1;
  const scan = (text: string) => {
    for (const match of text.matchAll(COUNTER_ID)) max = Math.max(max, Number(match[1]));
  };
  const visit = (item: unknown): void => {
    if (typeof item === "string") scan(item);
    else if (Array.isArray(item)) item.forEach(visit);
    else if (item !== null && typeof item === "object") {
      for (const [key, child] of Object.entries(item)) {
        scan(key);
        visit(child);
      }
    }
  };
  visit(value);
  return max;
}

/** `value` com cada handle (inteiro ou dentro de texto, em valor ou chave) trocado pelo id real. */
function unhandle(value: unknown, realOf: ReadonlyMap<string, CardInstanceId>): unknown {
  const text = (s: string): string => {
    const whole = realOf.get(s);
    if (whole !== undefined) return whole;
    return s.includes("?") ? s.replace(HANDLE_TOKEN, (t) => realOf.get(t) ?? t) : s;
  };
  if (typeof value === "string") return text(value);
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((item) => unhandle(item, realOf));
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) out[text(key)] = unhandle(item, realOf);
  return out;
}

/** Cópias disponíveis por `defId`, na ordem do pool. */
function remainingPool(pool: readonly string[], taken: ReadonlyMap<string, number>): string[] {
  const left = new Map(taken);
  const out: string[] = [];
  for (const defId of pool) {
    const n = left.get(defId) ?? 0;
    if (n > 0) left.set(defId, n - 1);
    else out.push(defId);
  }
  return out;
}

/**
 * Um estado completo coerente com `view` (a projeção de `seat`); ver o
 * cabeçalho do módulo. Lança `DeterminizeError` se o pool não cobre as zonas
 * ocultas.
 */
export function determinize(
  view: GameState,
  seat: Seat,
  defs: CardDefinitionMap,
  pool: DeterminizePool,
  rng: RngState,
): GameState {
  let current = rng;
  const draw = (bound: number): number => {
    const result = nextInt(current, bound);
    current = result.rng;
    return result.value;
  };
  const shuffled = <T>(items: readonly T[]): T[] => {
    const result = shuffle(current, items);
    current = result.rng;
    return result.items;
  };

  const handles = parseHandles(view);

  // 1. O que a projeção já mostra sai do pool do dono.
  const takenMain = { p1: new Map<string, number>(), p2: new Map<string, number>() };
  const takenRune = { p1: new Map<string, number>(), p2: new Map<string, number>() };
  for (const card of Object.values(view.cards)) {
    if (card.defId === HIDDEN_DEF_ID || card.token) continue;
    const def = defs[card.defId];
    if (!def) throw new DeterminizeError(`No definition for visible card ${card.defId}`);
    if (def.type === "legend" || def.type === "battlefield") continue;
    const taken = def.type === "rune" ? takenRune[card.owner] : takenMain[card.owner];
    taken.set(card.defId, (taken.get(card.defId) ?? 0) + 1);
  }

  // 2. Sorteia o que vai em cada handle.
  const realOf = new Map<string, CardInstanceId>();
  const defOf = new Map<CardInstanceId, string>();
  const isOwn = (owner: Seat) => owner === seat;
  const need = (owner: Seat, kind: string, left: number, wanted: number) => {
    if (left < wanted || (isOwn(owner) && left !== wanted)) {
      throw new DeterminizeError(
        `${owner}'s ${kind} pool has ${left} unseen cards for ${wanted} hidden ones`,
      );
    }
  };

  // Ids novos acima de todo id da projeção.
  let nextId = Math.max(maxCounter(view), -1) + 1;
  const mint = (): CardInstanceId => cardInstanceId(`c${nextId++}`);

  const assign = (info: HandleInfo, defId: string): void => {
    const id = mint();
    realOf.set(info.handle, id);
    defOf.set(id, defId);
  };

  for (const owner of SEATS) {
    const mine = handles.filter((h) => h.owner === owner);
    const facedown = mine.filter((h) => h.zone.startsWith("facedown."));
    const hand = mine.filter((h) => h.zone === "hand");
    const main = mine.filter((h) => h.zone === "mainDeck");
    const runes = mine.filter((h) => h.zone === "runeDeck");

    let left = remainingPool(pool[owner].mainDeck, takenMain[owner]);
    const wanted = facedown.length + hand.length + main.length;
    while (!isOwn(owner) && left.length < wanted && pool[owner].mainDeck.length > 0) {
      left = [...left, ...pool[owner].mainDeck];
    }
    need(owner, "main deck", left.length, wanted);
    // 811: uma carta Facedown tem Hidden.
    const isHidden = (defId: string) => defs[defId]?.keywords?.some((k) => k.id === "hidden");
    for (const info of facedown) {
      const candidates = left
        .map((defId, at) => ({ defId, at }))
        .filter(({ defId }) => isHidden(defId));
      if (candidates.length === 0) {
        // De fora do `mainDeck`: não gasta nenhuma das cartas dele.
        const outside = isOwn(owner) ? [] : (pool[owner].hidden ?? []).filter(isHidden);
        if (outside.length === 0) {
          throw new DeterminizeError(
            `No card with Hidden left in ${owner}'s pool for ${info.zone}`,
          );
        }
        assign(info, outside[draw(outside.length)]!);
        continue;
      }
      const picked = candidates[draw(candidates.length)]!;
      assign(info, picked.defId);
      left = left.filter((_, at) => at !== picked.at);
    }
    const mixed = shuffled(left);
    [...hand, ...main].forEach((info, at) => assign(info, mixed[at]!));

    const runeLeft = remainingPool(pool[owner].runeDeck, takenRune[owner]);
    need(owner, "rune deck", runeLeft.length, runes.length);
    const mixedRunes = shuffled(runeLeft);
    runes.forEach((info, at) => assign(info, mixedRunes[at]!));
  }

  for (const defId of defOf.values()) {
    if (!defs[defId]) throw new DeterminizeError(`No definition for pooled card ${defId}`);
  }

  // 3. Os cartões: visíveis como estão; cada handle vira uma carta real.
  const cards: Record<CardInstanceId, CardInstance> = {};
  for (const card of Object.values(view.cards)) {
    if (card.defId !== HIDDEN_DEF_ID) cards[card.id] = card;
  }
  for (const info of handles) {
    const id = realOf.get(info.handle)!;
    cards[id] = { ...info.entry, id, defId: defOf.get(id)! };
  }
  // O resto do estado, sem handles.
  const swept = unhandle({ ...view, cards: {} }, realOf) as GameState;

  // 4. Zonas ocultas: cartas vistas voltam com `seenBy`, e a ordem é sorteada.
  const drawn = new Set<CardInstanceId>(realOf.values());
  const markSeen = (id: CardInstanceId): void => {
    const card = cards[id];
    if (card && !drawn.has(id)) cards[id] = { ...card, seenBy: [seat] };
  };
  const players = { ...swept.players };
  for (const owner of SEATS) {
    const zones = swept.players[owner];
    const hiddenZone = (ids: readonly CardInstanceId[]): CardInstanceId[] => {
      ids.forEach(markSeen);
      return shuffled(ids);
    };
    players[owner] = {
      ...zones,
      mainDeck: hiddenZone(zones.mainDeck),
      runeDeck: hiddenZone(zones.runeDeck),
      hand: owner === seat ? zones.hand : hiddenZone(zones.hand),
    };
  }
  for (const bf of swept.battlefields) {
    const card = bf.facedown === null ? undefined : cards[bf.facedown];
    if (card && card.controller !== seat) markSeen(card.id);
  }

  // 4b. Itens na Chain ou gatilhos pendentes cuja fonte estava oculta na
  // projeção chegam com `defId === HIDDEN_DEF_ID` (a projeção esconde qual carta
  // oculta é). Numa partida real isso não acontece: a definição vem do estado
  // completo. Aqui a fonte reconstruída decide quando há uma carta; se não há
  // (um token que deixou de existir, ou uma carta oculta sem identidade
  // recuperável), a habilidade vira um gatilho neutro sem efeito, com uma
  // definição real de `defs` (nunca `__hidden__`).
  const fallbackDefId = (): string => {
    // Prefer a definition the seat cannot see (a hidden card of the rebuilt
    // state): the projection keeps hiding the payload, so `projectState` is
    // unchanged.
    const hidden = [...new Set(defOf.values())].sort()[0];
    if (hidden !== undefined) return hidden;
    const first = Object.keys(defs).sort()[0];
    if (first === undefined)
      throw new DeterminizeError("No card definitions to repair a hidden source");
    return first;
  };
  const validDefId = (preferred: string | undefined): string =>
    preferred !== undefined && preferred !== HIDDEN_DEF_ID && Object.hasOwn(defs, preferred)
      ? preferred
      : fallbackDefId();
  const noopEffect = { kind: "sequence" as const, steps: [] };
  const noopTriggered = (id: string): TriggeredAbility => ({
    id,
    kind: "triggered",
    trigger: { event: "cardPlayed" },
    effect: noopEffect,
  });
  const noopActivated = (id: string): ActivatedAbility => ({
    id,
    kind: "activated",
    cost: {},
    effect: noopEffect,
  });
  const repairedPending: PendingTrigger[] = swept.pendingTriggers.map((trigger) => {
    if (trigger.defId !== HIDDEN_DEF_ID) return trigger;
    const source = cards[trigger.sourceId];
    const printed =
      source === undefined
        ? undefined
        : defs[source.defId]?.abilities?.find(
            (ability): ability is TriggeredAbility =>
              ability.kind === "triggered" && ability.id === trigger.abilityId,
          );
    if (source !== undefined && printed !== undefined) return { ...trigger, defId: source.defId };
    const defId = validDefId(source?.defId);
    return { ...trigger, defId, ability: noopTriggered(trigger.abilityId) };
  });
  const repairedItems: ChainItem[] = swept.chain.items.map((item) => {
    const payload = item.payload as unknown as Record<string, unknown>;
    if (payload.defId !== HIDDEN_DEF_ID) return item;
    const source = item.sourceId === undefined ? undefined : cards[item.sourceId];
    const defId = validDefId(source?.defId);
    const id = item.abilityId ?? "hiddenSource";
    const ability = item.origin === "triggered" ? noopTriggered(id) : noopActivated(id);
    return {
      ...item,
      ...(item.abilityId === undefined ? { abilityId: id } : {}),
      payload: { ...payload, defId, ability } as unknown as ChainItem["payload"],
    };
  });

  // 5. O contador de ids e o rng do estado sorteado.
  const stateRng = seedRng(nextUint32(current).value);
  return {
    ...swept,
    cards,
    players,
    chain: { ...swept.chain, items: repairedItems },
    pendingTriggers: repairedPending,
    nextInstance: nextId,
    rng: stateRng,
  };
}
