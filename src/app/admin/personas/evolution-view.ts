/**
 * Monta o painel de evolução (#1319) a partir de `readPersonaEvolution`. Puro,
 * roda só no servidor (a rota importa; a tela recebe o resultado pronto).
 *
 * Regra do topo: "improving" só com a margem inteira acima de zero, "getting
 * worse" só com ela inteira abaixo. A diferença pareada do servidor é usada
 * quando é exatamente a comparação pedida; senão, duas amostras independentes
 * (Newcombe), que dá margem maior e nunca exagera.
 */
import { BOT_LEVELS, type BotLevel } from "@/lib/sim/ai";
import { findTournamentDeck } from "@/lib/sim/cards";
import type { LegendArt } from "@/lib/sim/cards/legend-art";
import { PERSONAS, findPersona } from "@/server/online/personas/catalog";
import type {
  PersonaEvolution,
  PersonaEvolutionMeasurement,
  PersonaEvolutionPersona,
  PersonaEvolutionVersion,
  PersonaRulerVersionSummary,
} from "@/server/online/personas/evolution";
import { wilsonInterval } from "@/server/online/personas/learning";
import { RULER_DECKS, gamesToSeparate } from "@/server/online/personas/ruler";
import { baselineWeights, type PersonaWeights } from "@/server/online/personas/style";
import type {
  Banner,
  BotTile,
  Change,
  Detail,
  EvolutionView,
  Fact,
  Rate,
  Row,
  RoundPoint,
  Section,
  Tone,
  VersionEntry,
  WhatChanged,
} from "./evolution-types";

/** O jogador que está no ar; o planejador é só amostra. */
export const LIVE_PLAYER = "heuristic";
const DECKS = RULER_DECKS.length;
const COMMAND = "pnpm personas:measure -- --apply";
const Z = 1.959963984540054;
const EPSILON = 1e-9;

const BOT_NAMES: Readonly<Record<BotLevel, string>> = {
  facil: "Easy",
  normal: "Normal",
  dificil: "Hard",
  mestre: "Master",
};

const WEIGHT_NAMES: Readonly<Record<string, string>> = {
  point: "Point",
  hold: "Hold",
  unit: "Units kept",
  hand: "Cards in hand",
  unusedEnergy: "Unused Energy",
  response: "Opponent’s reply",
  pressure: "Pressure",
  reserve: "Held Energy",
  caution: "Exposed units",
  guard: "Defense",
  risk: "Fights",
};

const NO_EFFECT =
  "No effect on play: the server plays with the heuristic, which ignores weights. They only count with the planner on.";

/* ---------- números ---------- */

const count = (value: number): string => value.toLocaleString("en-US");

function magnitude(value: number): string {
  const abs = Math.abs(value);
  if (abs < EPSILON) return "0";
  if (abs < 0.05) return abs.toFixed(2);
  return abs < 0.95 ? abs.toFixed(1) : String(Math.round(abs));
}

const signOf = (value: number): string => (value > EPSILON ? "+" : value < -EPSILON ? "−" : "");
export const signed = (value: number): string => `${signOf(value)}${magnitude(value)}`;
const signed1 = (value: number): string => {
  const text = Math.abs(value).toFixed(1);
  return `${text === "0.0" ? "" : signOf(value)}${text}`;
};
const percent = (value: number): string => `${Math.round(value)}%`;

export function toneOf(low: number, high: number): Tone {
  if (low > EPSILON) return "up";
  if (high < -EPSILON) return "down";
  return "flat";
}

/** Entradas em fração (0–1); saída em pontos percentuais. */
function change(value: number, low: number, high: number): Change {
  const points = { value: value * 100, low: low * 100, high: high * 100 };
  return {
    ...points,
    tone: toneOf(points.low, points.high),
    text: signed(points.value),
    range: `${signed(points.low)} to ${signed(points.high)}`,
  };
}

interface Tally {
  readonly wins: number;
  readonly games: number;
}

interface Delta {
  readonly value: number;
  readonly half: number;
  readonly low: number;
  readonly high: number;
}

/** Diferença entre duas amostras independentes (Newcombe). */
export function independentDifference(before: Tally, after: Tally): Delta {
  const pa = before.wins / before.games;
  const pb = after.wins / after.games;
  const a = wilsonInterval(before.wins, before.games);
  const b = wilsonInterval(after.wins, after.games);
  const value = pb - pa;
  const low = value - Math.hypot(pb - b.low, a.high - pa);
  const high = value + Math.hypot(b.high - pb, pa - a.low);
  return { value, low, high, half: (high - low) / 2 };
}

/** Junta as diferenças pareadas de partidas distintas (uma por bot). */
function pooled(
  parts: readonly { readonly games: number; readonly value: number; readonly half: number }[],
): Delta {
  const games = parts.reduce((sum, part) => sum + part.games, 0);
  const value = parts.reduce((sum, part) => sum + part.games * part.value, 0) / games;
  const half = Math.hypot(...parts.map((part) => part.games * part.half)) / games;
  return { value, half, low: value - half, high: value + half };
}

/** Média entre personas (cada uma pesa igual); quem não mudou entra como zero. */
function averaged(deltas: readonly (Delta | null)[]): Change {
  const n = deltas.length;
  const value = deltas.reduce((sum, delta) => sum + (delta?.value ?? 0), 0) / n;
  const half = Math.hypot(...deltas.map((delta) => delta?.half ?? 0)) / n;
  return change(value, value - half, value + half);
}

/* ---------- versões medidas ---------- */

interface Measured {
  readonly version: PersonaEvolutionVersion;
  readonly bots: ReadonlyMap<BotLevel, PersonaEvolutionMeasurement>;
  readonly complete: boolean;
  /** Menor número de decks cobertos entre os bots medidos. */
  readonly decks: number;
  /** Versão cujas partidas estas são (herança de versão só de pesos). */
  readonly source: number;
}

const measurementComplete = (row: PersonaEvolutionMeasurement): boolean =>
  row.decksCovered >= DECKS && (row.pairs === null || row.games >= row.pairs * DECKS * 2);

function measuredVersions(
  persona: PersonaEvolutionPersona,
  ruler: string,
): { readonly all: readonly PersonaEvolutionVersion[]; readonly measured: Measured[] } {
  const measured: Measured[] = [];
  const sources = new Map<number, number>();
  for (const version of persona.versions) {
    const bots = new Map<BotLevel, PersonaEvolutionMeasurement>();
    for (const row of version.measurements) {
      if (row.rulerVersion !== ruler || row.player !== LIVE_PLAYER) continue;
      const level = row.botLevel as BotLevel;
      const kept = bots.get(level);
      if (kept === undefined || row.measuredAt >= kept.measuredAt) bots.set(level, row);
    }
    const parents = [...bots.values()]
      .map((row) => row.inheritedFromVersion)
      .filter((from): from is number => from !== null);
    const source =
      parents.length === 0
        ? version.version
        : (sources.get(Math.max(...parents)) ?? Math.max(...parents));
    sources.set(version.version, source);
    if (bots.size === 0) continue;
    measured.push({
      version,
      bots,
      complete: bots.size === BOT_LEVELS.length && [...bots.values()].every(measurementComplete),
      decks: Math.min(...[...bots.values()].map((row) => row.decksCovered)),
      source,
    });
  }
  return { all: persona.versions, measured };
}

function tally(measured: Measured): Tally {
  const rows = [...measured.bots.values()];
  return {
    wins: rows.reduce((sum, row) => sum + row.wins, 0),
    games: rows.reduce((sum, row) => sum + row.games, 0),
  };
}

function rateOf(value: Tally, hollow: boolean): Rate {
  const interval = wilsonInterval(value.wins, value.games);
  return {
    value: value.games === 0 ? 0 : (value.wins / value.games) * 100,
    low: interval.low * 100,
    high: interval.high * 100,
    hollow,
  };
}

/** Diferença pareada do servidor, quando todos os bots comparam contra `base`. */
function pairedAgainst(base: number, current: Measured, sources: ReadonlyMap<number, number>) {
  const parts = [...current.bots.values()].map((row) =>
    row.paired !== null && (sources.get(row.paired.version) ?? row.paired.version) === base
      ? {
          games: row.paired.games,
          value: row.paired.difference,
          half: (row.paired.interval.high - row.paired.interval.low) / 2,
        }
      : null,
  );
  if (parts.length === 0 || parts.some((part) => part === null)) return null;
  return pooled(parts as { games: number; value: number; half: number }[]);
}

interface Player {
  readonly persona: PersonaEvolutionPersona;
  readonly measured: readonly Measured[];
  readonly start: Measured | null;
  readonly current: Measured | null;
  readonly sources: ReadonlyMap<number, number>;
  /** `null`: joga as mesmas partidas do começo. */
  readonly delta: Delta | null;
  readonly moved: boolean;
}

function playerOf(persona: PersonaEvolutionPersona, ruler: string): Player {
  const { measured } = measuredVersions(persona, ruler);
  const complete = measured.filter((entry) => entry.complete);
  const start = complete[0] ?? null;
  const current = complete.at(-1) ?? null;
  const sources = new Map(measured.map((entry) => [entry.version.version, entry.source]));
  const moved = start !== null && current !== null && start.source !== current.source;
  const delta = moved
    ? (pairedAgainst(start.source, current, sources) ??
      independentDifference(tally(start), tally(current)))
    : null;
  return { persona, measured, start, current, sources, delta, moved };
}

/* ---------- textos ---------- */

const day = (at: number): string =>
  new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

const legendOf = (deckId: string): string => findTournamentDeck(deckId)?.legend ?? deckId;
const shortLegend = (deckId: string): string => legendOf(deckId).split(" - ")[0]!;
const artOf = (deckId: string, art: LegendArt): string | null => art[legendOf(deckId)] ?? null;
const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
const listed = (items: readonly string[]): string =>
  items.length < 2
    ? (items[0] ?? "")
    : `${items.slice(0, -1).join(", ")} and ${items.at(-1) as string}`;

const TONE_WORD: Readonly<Record<Tone, string>> = {
  up: "Better",
  down: "Worse",
  flat: "Not clear yet",
  none: "Same",
};

/* ---------- histórico de versões ---------- */

function weightsOf(
  persona: PersonaEvolutionPersona,
  version: number,
): Readonly<Record<string, number>> | null {
  const record = persona.versions.find((entry) => entry.version === version)?.weights;
  if (record) return record;
  const style = findPersona(persona.personaId)?.styleId;
  return version === 0 && style !== undefined
    ? (baselineWeights(style) as PersonaWeights as Readonly<Record<string, number>>)
    : null;
}

const weightText = (value: number): string => String(Math.round(value * 1000) / 1000);

function whatChanged(
  persona: PersonaEvolutionPersona,
  version: PersonaEvolutionVersion,
  art: LegendArt,
): WhatChanged | null {
  if (version.version === 0 || version.previousVersion === null) return null;
  const rollback = /^rollback to version (\d+)/.exec(version.reason ?? "");
  if (rollback !== null) {
    return {
      kind: "rollback",
      label: "Rollback",
      items: [{ name: "to version", from: "", to: rollback[1]!, fromArt: null, toArt: null }],
    };
  }
  const previous = persona.versions.find((entry) => entry.version === version.previousVersion);
  if (previous !== undefined && previous.deckId !== version.deckId) {
    return {
      kind: "deck",
      label: "Deck",
      items: [
        {
          name: null,
          from: shortLegend(previous.deckId),
          to: shortLegend(version.deckId),
          fromArt: artOf(previous.deckId, art),
          toArt: artOf(version.deckId, art),
        },
      ],
    };
  }
  const before = weightsOf(persona, version.previousVersion);
  const after = weightsOf(persona, version.version);
  if (before === null || after === null) return null;
  const items = Object.keys(after)
    .filter(
      (key) => before[key] !== undefined && weightText(before[key]) !== weightText(after[key]!),
    )
    .map((key) => ({
      name: WEIGHT_NAMES[key] ?? key,
      from: weightText(before[key]!),
      to: weightText(after[key]!),
      fromArt: null,
      toArt: null,
    }));
  return items.length === 0 ? null : { kind: "weights", label: "Weight", items };
}

function history(player: Player, art: LegendArt, compared: boolean): VersionEntry[] {
  const { persona, measured, start, sources } = player;
  const catalog = persona.versions.find((entry) => entry.version === 0);
  // A versão 0 do catálogo não tem registro em `persona_versions`.
  const versions = [...persona.versions];
  if (catalog === undefined) {
    const deckId = findPersona(persona.personaId)?.tournamentDeckId ?? persona.deckId;
    versions.unshift({
      version: 0,
      deckId,
      weights: null,
      reason: null,
      previousVersion: null,
      createdAt: null,
      measurements: [],
    });
  }
  const withCatalog = { ...persona, versions };
  return [...versions].reverse().map((version) => {
    const entry = measured.find((item) => item.version.version === version.version);
    const inherited = entry !== undefined && entry.source !== version.version;
    const at =
      version.createdAt ??
      (entry === undefined
        ? null
        : Math.min(...[...entry.bots.values()].map((row) => row.measuredAt)));
    const isStart = start?.version.version === version.version;
    let chip: VersionEntry["chip"];
    let result: string | null = null;
    if (entry === undefined) {
      chip = { tone: "dashed", text: "Not measured yet" };
    } else if (!entry.complete) {
      chip = { tone: "dashed", text: `Can’t compare: ${entry.decks} of ${DECKS} decks` };
      result = `${percent(rateOf(tally(entry), true).value)} of ${count(tally(entry).games)} games`;
    } else {
      const total = tally(entry);
      const rate = percent((total.wins / total.games) * 100);
      result = `${rate} of ${count(total.games)} games`;
      if (inherited) {
        chip = { tone: "dashed", text: "No effect on play" };
        result = `Same games as v${entry.source}: ${rate}`;
      } else if (isStart) {
        chip = { tone: "muted", text: "Start" };
      } else {
        const rows = [...entry.bots.values()];
        const against = rows[0]!.paired?.version;
        const base = against === undefined ? undefined : (sources.get(against) ?? against);
        const delta = base === undefined ? null : pairedAgainst(base, entry, sources);
        if (delta === null) {
          chip = { tone: "dashed", text: "Can’t compare" };
        } else {
          const step = change(delta.value, delta.low, delta.high);
          chip = { tone: step.tone, text: TONE_WORD[step.tone] };
          result += `, ${step.text} from v${against} (${step.range})`;
        }
      }
    }
    const catalogNote =
      `Catalog version, with the ${shortLegend(version.deckId)} deck.` +
      (compared && versions.length === 1
        ? " No new version since, so these games still count."
        : "");
    return {
      label: `v${version.version}`,
      date: at === null ? null : day(at),
      chip,
      what: whatChanged(withCatalog, version, art),
      note:
        version.version === 0
          ? catalogNote
          : version.reason === null
            ? null
            : capital(version.reason),
      result,
    };
  });
}

function detail(player: Player, art: LegendArt, compared: boolean): Detail {
  const { persona, start, current, measured, moved } = player;
  const shown = current ?? measured.at(-1) ?? null;
  const versions = history(player, art, compared);
  const style = findPersona(persona.personaId)?.styleId ?? persona.styleId;
  const series = persona.points.map((point) => ({ date: day(point.at), value: point.after }));
  return {
    versions,
    footnote: versions.some((version) => version.chip.text === "No effect on play")
      ? NO_EFFECT
      : null,
    showNow: moved,
    bots: BOT_LEVELS.map((level) => {
      const now = shown?.bots.get(level);
      const first = (start ?? shown)?.bots.get(level);
      return {
        bot: BOT_NAMES[level],
        start: first === undefined ? null : percent(first.winRate * 100),
        now: moved && now !== undefined ? percent(now.winRate * 100) : null,
        rate: now === undefined ? null : rateOf(now, !shown!.complete),
      };
    }),
    points: {
      latest: series.length === 0 ? null : count(series.at(-1)!.value),
      series: series.length < 2 ? [] : series,
      empty:
        series.length === 0
          ? "No Ranked matches yet."
          : series.length < 2
            ? "The line starts with the second Ranked match."
            : null,
      note: `${style === null ? "" : `${capital(style)} style. `}Points move with the whole group, so they don’t prove progress on their own.`,
    },
  };
}

/* ---------- linhas ---------- */

/** A versão mais nova não tem medição e o que foi medido dela para trás joga como o começo. */
function pending(player: Player): boolean {
  const latest = player.persona.versions.at(-1)?.version ?? 0;
  return !player.moved && latest > (player.measured.at(-1)?.version.version ?? latest);
}

function row(player: Player, art: LegendArt, compared: boolean): Row {
  const { persona, start, current, measured, delta } = player;
  const shown = current ?? measured.at(-1)!;
  const total = tally(shown);
  const rate = rateOf(total, !shown.complete);
  // Deck, arte e número são os do resultado mostrado, não os da versão mais nova.
  const version = shown.version.version;
  const deck = shortLegend(shown.version.deckId);
  const style = persona.styleId;
  const latest = persona.versions.at(-1)?.version ?? 0;
  const newest = measured.at(-1)!.version.version;
  const newer =
    latest > newest
      ? ` · v${latest} not measured`
      : newest > version
        ? ` · v${newest} incomplete`
        : "";
  const base = {
    id: persona.personaId,
    nick: persona.nick,
    art: artOf(shown.version.deckId, art),
    detail: detail(player, art, compared),
  };
  if (!compared || start === null) {
    return {
      ...base,
      sub: `${style === null ? deck : `${deck} · ${style}`}${newer}`,
      tone: "none",
      change: null,
      rate,
      main: percent(rate.value),
      small: shown.complete
        ? `${percent(rate.low)}–${percent(rate.high)}`
        : `${count(total.games)} ${total.games === 1 ? "game" : "games"}`,
    };
  }
  const sub = latest === 0 ? `${deck} · no new version` : `${deck} · v${version}${newer}`;
  if (pending(player)) {
    return {
      ...base,
      art: artOf(persona.deckId, art),
      sub: `${shortLegend(persona.deckId)} · v${latest}`,
      tone: "none",
      change: null,
      rate: null,
      main: "–",
      small: `v${latest} not measured`,
    };
  }
  if (delta === null) {
    return {
      ...base,
      sub,
      tone: "none",
      change: null,
      rate: null,
      main: "Same",
      small: "as the start",
    };
  }
  const moved = change(delta.value, delta.low, delta.high);
  return {
    ...base,
    sub,
    tone: moved.tone,
    change: moved,
    rate: null,
    main: moved.text,
    small: moved.range,
  };
}

const byNick = (a: Row, b: Row): number => a.nick.localeCompare(b.nick);
const byMove = (a: Row, b: Row): number =>
  Math.abs(b.change!.value) - Math.abs(a.change!.value) || byNick(a, b);
const byRate = (a: Row, b: Row): number => b.rate!.value - a.rate!.value || byNick(a, b);

/* ---------- rodadas ---------- */

interface Round {
  readonly id: string | null;
  readonly at: number;
  readonly complete: boolean;
  readonly decks: number;
  readonly games: number;
}

function roundsOf(evolution: PersonaEvolution, ruler: string): Round[] {
  const rows = evolution.personas.flatMap((persona) =>
    persona.versions.flatMap((version) =>
      version.measurements.filter(
        (measurement) =>
          measurement.rulerVersion === ruler &&
          measurement.player === LIVE_PLAYER &&
          measurement.inheritedFromVersion === null,
      ),
    ),
  );
  return evolution.group
    .filter((round) => round.rulerVersion === ruler && round.player === LIVE_PLAYER)
    .map((round) => {
      const own = rows.filter((entry) => entry.roundId === round.roundId);
      return {
        id: round.roundId,
        at: round.measuredAt,
        complete:
          own.every(measurementComplete) &&
          // O retrato do servidor repete bots antigos: conta só o que a rodada mediu.
          BOT_LEVELS.every((level) =>
            round.byBot.some((bot) => bot.botLevel === level && bot.measuredPersonas > 0),
          ),
        decks: own.length === 0 ? DECKS : Math.min(...own.map((entry) => entry.decksCovered)),
        games: own.reduce((sum, entry) => sum + entry.games, 0),
      };
    });
}

function tiles(
  evolution: PersonaEvolution,
  ruler: string,
  rounds: readonly Round[],
  players: readonly Player[],
  compared: boolean,
  moved: boolean,
): BotTile[] {
  const lastComplete = rounds.filter((round) => round.complete).at(-1);
  const now = lastComplete ?? rounds.at(-1);
  const excluded = rounds.filter(
    (round) => !round.complete && lastComplete !== undefined && round.at > lastComplete.at,
  );
  return BOT_LEVELS.map((level) => {
    // Uma posição por rodada, para nenhum valor cair na data errada.
    const points: ((RoundPoint & { readonly games: number; readonly id: string | null }) | null)[] =
      [];
    for (const round of rounds) {
      const bot = evolution.bots.find(
        (entry) =>
          entry.rulerVersion === ruler &&
          entry.player === LIVE_PLAYER &&
          entry.botLevel === level &&
          entry.roundId === round.id,
      );
      if (bot === undefined || bot.measuredPersonas === 0) {
        points.push(null);
        continue;
      }
      points.push({
        id: round.id,
        date: day(round.at),
        rate: bot.deckWinRate * 100,
        low: bot.interval.low * 100,
        high: bot.interval.high * 100,
        decks: round.complete ? bot.decksCovered : round.decks,
        complete: round.complete,
        games: bot.games,
      });
    }
    const current =
      points.find((point) => point !== null && point.id === now?.id) ??
      points.filter((point) => point !== null).at(-1);
    let delta: BotTile["change"] = null;
    if (compared && moved) {
      const moves = players
        .filter((player) => player.start !== null)
        .map((player) => {
          if (!player.moved) return null;
          const after = player.current!.bots.get(level)!;
          const before = player.start!.bots.get(level)!;
          return after.paired !== null &&
            (player.sources.get(after.paired.version) ?? after.paired.version) ===
              player.start!.source
            ? {
                value: after.paired.difference,
                half: (after.paired.interval.high - after.paired.interval.low) / 2,
                low: after.paired.interval.low,
                high: after.paired.interval.high,
              }
            : independentDifference(before, after);
        });
      const mean = averaged(moves);
      delta = {
        ...mean,
        text: signed1(mean.value),
        range: `${signed1(mean.low)} to ${signed1(mean.high)}`,
        margin: `±${((mean.high - mean.low) / 2).toFixed(1)}`,
      };
    }
    const incomplete = current?.complete === false;
    const margin = !current ? 0 : Math.round((current.high - current.low) / 2);
    const notes: string[] = [];
    if (current) {
      if (!compared) {
        notes.push(
          incomplete
            ? `At least ±${margin}, luck only`
            : `Margin ${percent(current.low)} to ${percent(current.high)}`,
        );
      }
      const left =
        excluded.length === 0 ? "" : `. ${listed(excluded.map((round) => day(round.at)))} left out`;
      notes.push(
        `${count(current.games)} games · ${current.decks} of ${DECKS} decks${incomplete ? ", incomplete" : ""}${left}`,
      );
    }
    return {
      bot: BOT_NAMES[level],
      rate: current
        ? { value: current.rate, low: current.low, high: current.high, hollow: incomplete }
        : null,
      change: delta,
      points: points.map((point) => {
        if (point === null) return null;
        const { date, rate, low, high, decks, complete } = point;
        return { date, rate, low, high, decks, complete };
      }),
      notes,
      warn: incomplete || excluded.length > 0,
    };
  });
}

/* ---------- régua ---------- */

function changedParts(ruler: PersonaRulerVersionSummary): string {
  const parts = [
    ...ruler.changedBots.map((level) => BOT_NAMES[level]),
    ...(ruler.changedDecks ? ["the bot decks"] : []),
    ...(ruler.changedSeeds ? ["the seeds"] : []),
  ];
  return parts.length === 0 ? "The ruler" : capital(listed(parts));
}

function rulerBanner(
  shown: PersonaRulerVersionSummary,
  latest: PersonaRulerVersionSummary,
): Banner | null {
  if (shown.rulerVersion !== latest.rulerVersion) {
    return {
      kind: "older",
      strong: "You’re looking at an older ruler.",
      text: "Its numbers can’t be compared with the new ones.",
      link: { label: "Back to the current ruler", ruler: null },
    };
  }
  if (shown.previousRulerVersion === null) return null;
  return {
    kind: "ruler",
    strong: `${changedParts(shown)} changed on ${day(shown.firstMeasuredAt)}, so the series started again.`,
    text: "The measurements before it used another ruler.",
    link: { label: "See the previous series", ruler: shown.previousRulerVersion },
  };
}

/* ---------- visão ---------- */

export function emptyView(available: boolean): EvolutionView {
  return {
    state: "empty",
    title: "No measurements yet",
    body: "A measurement plays every persona against Easy, Normal, Hard and Master with the same seeds and decks. The first one is the starting point.",
    command: COMMAND,
    note: available
      ? "It runs on the computer, not on the server, and takes hours."
      : "This database doesn’t have the measurement tables yet. The command runs on the computer, not on the server, and takes hours.",
  };
}

export function buildEvolutionView(
  evolution: PersonaEvolution,
  options: { readonly art: LegendArt; readonly ruler?: string | null },
): EvolutionView {
  const measuredIn = (ruler: string): boolean =>
    evolution.group.some((round) => round.rulerVersion === ruler && round.player === LIVE_PLAYER);
  const rulers = evolution.rulers
    .filter((entry) => measuredIn(entry.rulerVersion))
    .sort((a, b) => a.lastMeasuredAt - b.lastMeasuredAt);
  const latest = rulers.at(-1);
  if (latest === undefined) return emptyView(evolution.available);
  const shown = rulers.find((entry) => entry.rulerVersion === options.ruler) ?? latest;
  const ruler = shown.rulerVersion;
  const rounds = roundsOf(evolution, ruler);
  const complete = rounds.filter((round) => round.complete);
  const players = evolution.personas
    .map((persona) => playerOf(persona, ruler))
    .filter((player) => player.measured.length > 0);
  const comparable = players.filter((player) => player.start !== null);
  const movers = comparable.filter((player) => player.moved);
  // Comparar pede pelo menos uma versão nova medida ou uma segunda rodada.
  // Uma rodada só, sem versão que jogue diferente, é ponto de partida.
  const compared = movers.length > 0 || (comparable.length > 0 && complete.length > 1);

  const perVersion = comparable.map((player) => tally(player.current!).games);
  const fewest = Math.min(...perVersion);
  const mean = Math.round(perVersion.reduce((sum, games) => sum + games, 0) / perVersion.length);
  const personas = (n: number): string => `${n} ${n === 1 ? "persona" : "personas"}`;

  let title: string;
  let body: string;
  let group: Change | null = null;
  const notes: string[] = [];
  if (comparable.length === 0) {
    const last = rounds.at(-1)!;
    title = "This measurement can’t be compared";
    body =
      last.decks < DECKS
        ? `It played ${last.decks} of the ${DECKS} bot decks, and the missing decks shift the result. The margins only cover luck.`
        : "It stopped before the end of the battery against all four bots. The margins only cover luck.";
    notes.push(
      `A complete measurement plays all ${DECKS} bot decks against each of the four bots.`,
    );
  } else if (!compared) {
    title =
      shown.previousRulerVersion === null ? "This is the starting point" : "A new starting point";
    body =
      "There is one measurement, so there is nothing to compare yet. The next versions are measured against these numbers.";
  } else if (movers.length === 0) {
    title = "Nothing has changed yet";
    body = "No persona plays differently from the start, so there is nothing to compare.";
  } else {
    group = averaged(comparable.map((player) => player.delta));
    if (group.tone === "flat") {
      title = "Too early to tell";
      body = `The change so far is ${group.text} in every 100 games, but the margin goes from ${group.range}, so it can still be zero.`;
    } else {
      const up = group.tone === "up";
      title = up ? "The group is improving" : "The group is getting worse";
      body = `Against the fixed bots, the ${personas(comparable.length)} win ${magnitude(group.value)} ${up ? "more" : "fewer"} in every 100 games than at the start. The margin goes from ${group.range}.`;
    }
    const delta = Math.round(Z * Math.sqrt(0.5 / fewest) * 100);
    const rate =
      comparable.reduce((sum, player) => {
        const total = tally(player.current!);
        return sum + total.wins / total.games;
      }, 0) / comparable.length;
    notes.push(
      `One persona alone needs a change of about ${delta} points to stand out at ${count(fewest)} games per version. Seeing a 5-point change takes about ${count(gamesToSeparate(rate))}.`,
    );
  }
  if (players.length > comparable.length && comparable.length > 0) {
    const left = players.length - comparable.length;
    notes.push(`${personas(left)} left out: no complete measurement yet.`);
  }

  const last = rounds.at(-1)!;
  const lastDecks = last.decks;
  const facts: Fact[] = [
    { label: "Ruler", value: ruler.slice(0, 11), warn: false },
    complete.length > 1
      ? {
          label: "Measurements",
          value: `${complete.length}, ${day(complete[0]!.at)} to ${day(complete.at(-1)!.at)}`,
          warn: false,
        }
      : { label: "Measured", value: day((complete[0] ?? last).at), warn: false },
    {
      label: "Games per version",
      value:
        comparable.length === 0
          ? "Incomplete"
          : perVersion.every((games) => games === mean)
            ? count(mean)
            : `${count(mean)} on average`,
      warn: comparable.length === 0,
    },
    {
      label: "Bot decks",
      value: `${lastDecks} of ${DECKS}${!last.complete && complete.length > 0 ? " in the last one" : ""}`,
      warn: lastDecks < DECKS,
    },
    ...(players.length < PERSONAS.length
      ? [{ label: "Personas", value: `${players.length} of ${PERSONAS.length}`, warn: true }]
      : []),
  ];

  let banner = rulerBanner(shown, latest);
  const lastComplete = complete.at(-1);
  if (banner?.kind !== "older" && lastComplete !== undefined && !last.complete) {
    banner = {
      kind: "incomplete",
      strong: `The ${day(last.at)} measurement can’t be compared.`,
      text:
        (lastDecks < DECKS
          ? `It played ${lastDecks} of the ${DECKS} bot decks, and the missing decks shift the result.`
          : "It didn’t finish the battery.") + ` The comparison stops at ${day(lastComplete.at)}.`,
      link: null,
    };
  }

  const rows = players.map((player) => ({ player, row: row(player, options.art, compared) }));
  const pick = (keep: (player: Player) => boolean): Row[] =>
    rows.filter((entry) => keep(entry.player)).map((entry) => entry.row);
  const sections: Section[] = compared
    ? [
        {
          key: "up",
          title: "Clearly up",
          initial: 8,
          rows: pick((p) => p.delta !== null)
            .filter((r) => r.tone === "up")
            .sort(byMove),
        },
        {
          key: "down",
          title: "Clearly down",
          initial: 8,
          rows: pick((p) => p.delta !== null)
            .filter((r) => r.tone === "down")
            .sort(byMove),
        },
        {
          key: "flat",
          title: "Not clear yet",
          initial: 4,
          rows: pick((p) => p.delta !== null)
            .filter((r) => r.tone === "flat")
            .sort(byMove),
        },
        {
          key: "same",
          title: "Play the same as at the start",
          initial: 0,
          rows: pick((p) => p.start !== null && !p.moved && !pending(p)).sort(byNick),
        },
        {
          key: "unmeasured",
          title: "Can’t compare yet",
          initial: 0,
          rows: pick((p) => p.start === null || pending(p)).sort(byNick),
        },
      ]
    : [
        {
          key: "start",
          title: "Highest win rate first",
          initial: 8,
          rows: pick(() => true).sort(byRate),
        },
      ];

  const spread = sections
    .flatMap((section) => section.rows)
    .flatMap((entry) => (entry.change === null ? [] : [entry.change.low, entry.change.high]))
    .map(Math.abs);
  const scale = (values: readonly number[]): number =>
    Math.min(100, Math.ceil(Math.max(10, ...values) / 10) * 10);
  const botTiles = tiles(evolution, ruler, rounds, players, compared, movers.length > 0);

  return {
    state: "ready",
    banner,
    verdict: {
      title,
      body,
      change: group,
      limit: scale(group === null ? [] : [Math.abs(group.low), Math.abs(group.high)]),
      notes,
    },
    facts,
    compared,
    botsNote: `Average of the ${personas(players.length)}, each bot deck counts the same`,
    tiles: botTiles,
    roundDates: rounds.map((round) => day(round.at)),
    list: {
      title: compared ? "Who moved" : "Where each persona starts",
      note: compared
        ? "Change since the start, all four bots, 95% margin"
        : "All four bots, 95% margin",
      none:
        compared && !sections.some((s) => (s.key === "up" || s.key === "down") && s.rows.length > 0)
          ? "No persona moved more than its margin yet."
          : null,
      limit: scale(spread),
      sections: sections.filter((section) => section.rows.length > 0),
    },
  };
}
