/* eslint-disable @typescript-eslint/no-explicit-any */
/** Partidas jogadas da mão: só createGame e applyIntent com intents; nada mexe no estado (#1400). */
import {
  applyIntent,
  createGame,
  legalIntents,
  getMight,
  DEFAULT_RULES,
  type CardDefinition,
  type GameState,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import { findCatalogCard, toCardDefinition, cardIdOf, withTokenDefinitions } from "@/lib/sim/cards";

export interface Side {
  legend?: string;
  champion?: string;
  hand?: string[];
  deck?: string[];
  runes?: string | string[];
  fields?: string;
}
export type Answer = unknown | ((d: any, g: G) => unknown);
export type G = ReturnType<typeof game>;
export const VS = "Vanguard Sergeant"; // vanilla 4 Might, custo 4
export const PORO = "Daring Poro"; // 2 Might, Assault
export const MATE = "First Mate";
export const ALL_RUNES = [
  "Fury Rune",
  "Calm Rune",
  "Mind Rune",
  "Body Rune",
  "Chaos Rune",
  "Order Rune",
];

const defCache = new Map<string, CardDefinition>();
const def = (n: string) => {
  let d = defCache.get(n);
  if (!d) {
    const c = findCatalogCard(n);
    if (!c) throw new Error("no card " + n);
    defCache.set(n, (d = toCardDefinition(c)));
  }
  return d;
};

export function game(p1: Side = {}, p2: Side = {}, opts: { first?: Seat; skip?: number } = {}) {
  const names = new Set<string>();
  const cfg = (s: Side) => {
    const legend = s.legend ?? "Diana - Scorn of the Moon";
    const champion = s.champion ?? VS;
    const runes =
      s.runes === undefined ? ["Order Rune"] : Array.isArray(s.runes) ? s.runes : [s.runes];
    const runeDeck = Array.from({ length: 12 }, (_, i) => runes[i % runes.length]!);
    const field = s.fields ?? "Seat of Power";
    const fill = s.deck ?? [VS];
    const want = s.hand ?? [];
    const main = [...want, ...want, ...want];
    for (let i = 0; main.length < 30; i++) main.push(fill[i % fill.length]!);
    [legend, champion, ...main, ...runeDeck, field].forEach((n) => names.add(n));
    return {
      legend: cardIdOf(legend),
      champion: cardIdOf(champion),
      mainDeck: main.map(cardIdOf),
      runeDeck: runeDeck.map(cardIdOf),
      battlefields: [field, field, field].map(cardIdOf),
    };
  };
  const players = { p1: cfg(p1), p2: cfg(p2) };
  const defsRec: Record<string, CardDefinition> = {};
  for (const n of names) defsRec[cardIdOf(n)] = def(n);
  const defs = withTokenDefinitions(defsRec);
  const first = opts.first ?? "p1";
  let state!: GameState;
  const has = (st: GameState, seat: Seat, side: Side) => {
    const hand = st.players[seat].hand.map((id) => st.cards[id]!.defId);
    return (side.hand ?? []).every((n) => {
      const i = hand.indexOf(cardIdOf(n));
      if (i < 0) return false;
      hand.splice(i, 1);
      return true;
    });
  };
  let skip = opts.skip ?? 0;
  let config!: Parameters<typeof createGame>[0];
  const intents: IntentInput[] = [];
  for (let seed = 1; ; seed++) {
    config = { seed, mode: "duel", players, firstPlayer: first };
    state = createGame(config, defs);
    if (has(state, "p1", p1) && has(state, "p2", p2) && skip-- <= 0) break;
    if (seed > 60000) throw new Error("no seed");
  }
  const log: string[] = [];
  const g = {
    defs,
    log,
    config,
    intents,
    get s() {
      return state;
    },
    def: (id: string) => defs[state.cards[id as never]!.defId]!,
    name: (id: string) => (state.cards[id as never] ? `${g.def(id).name}#${id}` : `gone#${id}`),
    c: (id: string) => state.cards[id as never] as any,
    apply(intent: IntentInput) {
      const r = applyIntent(state, intent, defs, DEFAULT_RULES);
      state = r.state;
      intents.push(r.intent);
      log.push(describe(intent));
      return r;
    },
    legal: (seat: Seat) => legalIntents(state, seat, defs),
    ids(
      seat: Seat,
      zone: "hand" | "base" | "trash" | "banishment" | "bf" | "all" | "deck",
      name?: string,
    ): string[] {
      let list: readonly string[];
      if (zone === "bf") list = state.battlefields.flatMap((b) => [...b.units, ...b.gear]);
      else if (zone === "all")
        list = [
          ...state.players[seat].base,
          ...state.battlefields.flatMap((b) => [...b.units, ...b.gear]),
        ];
      else if (zone === "deck") list = (state.players[seat] as any).mainDeck;
      else list = (state.players[seat] as any)[zone];
      return list.filter((id) => {
        const c = state.cards[id as never] as any;
        if (!c) return false;
        return (
          (zone === "bf" || zone === "all" ? c.controller === seat : true) &&
          (!name || g.def(id).name === name)
        );
      });
    },
    /** Primeiro objeto do nome na mesa (base ou battlefield). */
    u(seat: Seat, name: string): string {
      const id = g.ids(seat, "all", name)[0] ?? g.ids(seat, "base", name)[0];
      if (!id) throw new Error(`${seat} has no ${name} on board`);
      return id;
    },
    might: (id: string) => getMight(state, defs, id as never, DEFAULT_RULES.effectProviders),
    bf: (i = 0) => state.battlefields[i]!.card as string,
    bfOf: (id: string) =>
      state.battlefields.findIndex(
        (b) => b.units.includes(id as never) || b.gear.includes(id as never),
      ),
    loc: (id: string): string => {
      const i = g.bfOf(id);
      if (i >= 0) return `bf${i}`;
      for (const seat of ["p1", "p2"] as const)
        for (const z of ["base", "hand", "trash", "banishment", "championZone", "mainDeck"])
          if ((state.players[seat] as any)[z]?.includes(id)) return `${seat}.${z}`;
      return "gone";
    },
    hand: (seat: Seat) => state.players[seat].hand.length,
    score: (seat: Seat) => state.players[seat].points,
    runes: (seat: Seat) => state.players[seat].base.filter((id) => g.def(id).type === "rune"),
    ready: (seat: Seat) => g.runes(seat).filter((id) => !g.c(id).exhausted).length,
    trash: (seat: Seat) => state.players[seat].trash.map((id) => g.def(id).name),
    options(seat: Seat, name: string) {
      return g
        .legal(seat)
        .filter((i) => i.type === "playCard" && g.def(i.cardId as string).name === name) as any[];
    },
    canPlay: (seat: Seat, name: string) => g.options(seat, name).length > 0,
    canActivate: (seat: Seat, name: string) =>
      g
        .legal(seat)
        .some((i) => i.type === "activateAbility" && g.def(i.sourceId as string).name === name),
    /** Joga da mão / Champion Zone; `where` = "base" ou índice do battlefield. `from` restringe o id. */
    play(seat: Seat, name: string, where?: "base" | number, from?: string) {
      const opts = g.options(seat, name).filter((i) => !from || i.cardId === from);
      const pick = opts.find((i) => {
        if (where === undefined) return true;
        if (where === "base") return !i.location || i.location.kind === "base";
        return i.location?.kind === "battlefield" && i.location.id === g.bf(where);
      });
      if (!pick)
        throw new Error(
          `${seat} cannot play ${name} (${where}); options=${opts.length} pending=${JSON.stringify(g.pending())} ready=${g.ready(seat)}/${g.runes(seat).length}`,
        );
      return g.apply(pick);
    },
    activate(seat: Seat, name: string, abilityId?: string) {
      const all = g.legal(seat).filter((i) => i.type === "activateAbility") as any[];
      const pick = all.find(
        (i) => g.def(i.sourceId).name === name && (!abilityId || i.abilityId === abilityId),
      );
      if (!pick)
        throw new Error(
          `${seat} cannot activate ${name}; pending=${JSON.stringify(g.pending())} ${JSON.stringify(all.map((i) => [g.name(i.sourceId), i.abilityId]))}`,
        );
      return g.apply(pick);
    },
    pending: () =>
      state.pendingDecision && {
        seat: state.pendingDecision.seat,
        kind: state.pendingDecision.kind,
        options: state.pendingDecision.options.map((o) =>
          typeof o === "string" && state.cards[o as never] ? g.name(o) : o,
        ),
      },
    options_: () => (state.pendingDecision?.options ?? []) as any[],
    decide(answer: unknown) {
      const d = state.pendingDecision;
      if (!d) throw new Error("no pending decision; log=" + log.slice(-4).join(" | "));
      const exact = g
        .legal(d.seat)
        .find((i) => i.type === "decide" && JSON.stringify(i.answer) === JSON.stringify(answer));
      try {
        return g.apply(exact ?? { type: "decide", seat: d.seat, decisionId: d.id, answer });
      } catch (e) {
        throw new Error(
          `${(e as Error).message}; answer=${JSON.stringify(answer)} pending=${JSON.stringify(g.pending())} params=${JSON.stringify(d.params)} log=${log.slice(-4).join(" | ")}`,
        );
      }
    },
    pass() {
      for (const seat of ["p1", "p2"] as const) {
        const i = g.legal(seat).find((x) => x.type === "passPriority" || x.type === "passFocus");
        if (i) {
          g.apply(i);
          return true;
        }
      }
      return false;
    },
    /** Passa até ficar aberto; cada decisão consome a próxima resposta da fila (orderItems é automático). */
    settle(...answers: Answer[]) {
      for (let n = 0; n < 300; n++) {
        const d = state.pendingDecision;
        if (d) {
          if (d.kind === "orderItems" && !answers.length) {
            g.decide(d.options);
            continue;
          }
          if (d.kind === "assignCombatDamage") {
            g.apply(g.legal(d.seat).find((i) => i.type === "decide")!);
            continue;
          }
          if (!answers.length) return g;
          const a = answers.shift();
          g.decide(typeof a === "function" ? (a as any)(d, g) : a);
          continue;
        }
        if (!g.pass()) return g;
      }
      throw new Error("settle loop");
    },
    start() {
      for (const seat of [
        state.turn.firstPlayer,
        state.turn.firstPlayer === "p1" ? "p2" : "p1",
      ] as Seat[])
        g.apply({ type: "mulligan", seat, cardIds: [] });
      g.apply({ type: "startGame", seat: state.turn.firstPlayer });
      g.settle();
      return g;
    },
    end(...answers: Answer[]) {
      g.apply({ type: "endTurn", seat: state.turn.turnPlayer });
      g.settle(...answers);
      return g;
    },
    turns(n: number) {
      for (let i = 0; i < n; i++) g.end();
      return g;
    },
    g_zone: () => state.players.p1.championZone[0]! as string,
    turnOf(seat: Seat) {
      for (let i = 0; i < 4 && state.turn.turnPlayer !== seat; i++) g.end();
      return g;
    },
    /** Avança turnos até `seat` poder jogar `name` no próprio turno; joga e resolve. Devolve o id. */
    put(seat: Seat, name: string, where: "base" | number = "base", ...answers: Answer[]): string {
      for (let i = 0; i < 24; i++) {
        if (state.turn.turnPlayer === seat) {
          const opts = g.options(seat, name);
          if (opts.length) {
            const before = new Set(g.ids(seat, "all"));
            const card = opts[0].cardId as string;
            g.play(seat, name, where);
            g.settle(...answers);
            return g.c(card) ? card : g.ids(seat, "all", name).find((x) => !before.has(x))!;
          }
        }
        g.end();
      }
      throw new Error(
        `${seat} never able to play ${name}; hand=${state.players[seat].hand.map((x) => g.def(x).name)} state=${log.slice(-3)}`,
      );
    },
    /** Avança até o turno de `seat` com a unidade ready, move para o battlefield e resolve. */
    to(seat: Seat, id: string, dest: "base" | number, ...answers: Answer[]) {
      for (let i = 0; i < 8; i++) {
        if (state.turn.turnPlayer === seat && g.c(id) && !g.c(id).exhausted) {
          g.move(seat, [id], dest);
          g.settle(...answers);
          return g;
        }
        g.end();
      }
      throw new Error(`${seat} cannot move ${g.name(id)} at ${g.loc(id)}`);
    },
    /** Avança turnos até o turno de `seat` com ao menos `n` runas e, se dado, `name` jogável. */
    ready_for(seat: Seat, name?: string, n = 0) {
      for (let i = 0; i < 30; i++) {
        if (
          state.turn.turnPlayer === seat &&
          g.runes(seat).length >= n &&
          (!name || g.canPlay(seat, name))
        )
          return g;
        g.end();
      }
      throw new Error(
        `${seat} never ready for ${name} (${n} runes); hand=${state.players[seat].hand.map((x) => g.def(x).name)}`,
      );
    },
    /** Como `to`, mas só declara o move: showdown/gatilhos ficam para o chamador. */
    attack(seat: Seat, id: string, dest = 0) {
      for (let i = 0; i < 8; i++) {
        if (state.turn.turnPlayer === seat && !g.c(id).exhausted) {
          g.move(seat, [id], dest);
          return g;
        }
        g.end();
      }
      throw new Error("cannot attack");
    },
    buff: (id: string): number => g.c(id).counters?.buff ?? 0,
    xp: (seat: Seat): number => state.players[seat].xp ?? 0,
    pool: (seat: Seat) => (state as any).runePools[seat],
    spent: (seat: Seat) => g.runes(seat).length - g.ready(seat),
    move(seat: Seat, ids: string[], to: "base" | number) {
      return g.apply({
        type: "standardMove",
        seat,
        unitIds: ids as never,
        destination:
          to === "base" ? { kind: "base", seat } : { kind: "battlefield", id: g.bf(to) as never },
      });
    },
  };
  function describe(i: any): string {
    if (i.type === "playCard")
      return `${i.seat} play ${g.name(i.cardId)}${i.location ? " @" + i.location.kind : ""}`;
    if (i.type === "standardMove") return `${i.seat} move ${i.unitIds.length}`;
    if (i.type === "decide") return `${i.seat} decide ${JSON.stringify(i.answer)}`;
    return `${i.seat ?? ""} ${i.type}`;
  }
  return g;
}

export const first = (d: any) =>
  d.kind === "yesNo"
    ? true
    : d.kind === "orderItems"
      ? d.options
      : d.kind === "chooseObjects" || d.kind === "chooseMode"
        ? d.options.slice(0, d.params.max ?? 1)
        : d.options[0];

export const R = {
  fury: "Fury Rune",
  calm: "Calm Rune",
  mind: "Mind Rune",
  body: "Body Rune",
  chaos: "Chaos Rune",
  order: "Order Rune",
};
