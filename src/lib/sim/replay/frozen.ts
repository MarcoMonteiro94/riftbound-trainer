/**
 * Os passos prontos de um replay (#1440): o servidor guarda no fim da partida o
 * que a tela mostra em cada passo, na versão em que foi jogada, e a leitura não
 * depende mais das regras nem das cartas de hoje. Puro, sem motor: este módulo
 * só empacota, escolhe o que cada leitor vê e completa o que não existia.
 *
 * O formato tem versão própria (`FROZEN_REPLAY_VERSION`). Campo novo na mesa
 * não muda a versão: ganha um valor padrão nas constantes `*_DEFAULTS` (o
 * typecheck cobra). Mudança que um padrão não resolve sobe a versão e precisa
 * ler a anterior.
 */

import type {
  BattlefieldView,
  CardView,
  PlayerView,
  RuneView,
  TableView,
} from "@/lib/sim/client/table-view";
import type { Seat } from "@/lib/sim/engine";
import type { MatchReplay } from "./format";
import type { ReplayFrame } from "./table";
import type { ReplayLine, ReplayMark, ReplayStep, ReplayTimeline } from "./timeline";

export const FROZEN_REPLAY_VERSION = 1;

/** Quem lê o log: cada jogador, ou quem não jogou (admin). */
export type ReplayAudience = Seat | "spectator";

interface FrozenStepBase {
  readonly turn: number;
  readonly seat: Seat | null;
  readonly type: ReplayStep["type"];
  readonly score: Readonly<Record<Seat, number>>;
  readonly changesTable: boolean;
  readonly chain: string | null;
  readonly winner: Seat | null;
}

/** As duas mesas de quem está embaixo: mão do oponente aberta e escondida. */
export type FrozenTables = readonly [open: TableView, hidden: TableView];

export interface FrozenStep extends FrozenStepBase {
  readonly lines: Readonly<Record<ReplayAudience, readonly ReplayLine[]>>;
  readonly tables: Readonly<Record<Seat, FrozenTables>>;
}

/** O que o banco guarda: os passos para todos os leitores. */
export interface FrozenReplay {
  readonly v: typeof FROZEN_REPLAY_VERSION;
  readonly marks: readonly ReplayMark[];
  readonly steps: readonly FrozenStep[];
}

export interface ReaderStep extends FrozenStepBase {
  readonly lines: readonly ReplayLine[];
  readonly tables: FrozenTables;
}

/** O que um leitor recebe: só o log e as mesas dele. */
export interface ReaderReplay {
  readonly v: typeof FROZEN_REPLAY_VERSION;
  readonly marks: readonly ReplayMark[];
  readonly steps: readonly ReaderStep[];
}

export function replayForReader(
  frozen: FrozenReplay,
  viewer: Seat,
  spectator: boolean,
): ReaderReplay {
  return {
    v: frozen.v,
    marks: frozen.marks,
    steps: frozen.steps.map(({ lines, tables, ...step }) => ({
      ...step,
      lines: lines[spectator ? "spectator" : viewer],
      tables: tables[viewer],
    })),
  };
}

/**
 * Cada objeto e lista aparece uma vez em `nodes` (os filhos antes dos pais) e é
 * citado como `[índice]`: a mesa quase não muda entre passos, e sem isso uma
 * partida tem megabytes.
 */
export interface Packed {
  readonly nodes: readonly unknown[];
  readonly root: unknown;
}

export function pack(value: unknown): Packed {
  const nodes: unknown[] = [];
  const known = new Map<string, number>();
  const encode = (item: unknown): unknown => {
    if (typeof item !== "object" || item === null) return item;
    const node = Array.isArray(item)
      ? item.map(encode)
      : Object.fromEntries(
          Object.entries(item)
            .filter(([, child]) => child !== undefined)
            .map(([key, child]) => [key, encode(child)]),
        );
    const text = JSON.stringify(node);
    let index = known.get(text);
    if (index === undefined) {
      index = nodes.push(node) - 1;
      known.set(text, index);
    }
    return [index];
  };
  return { root: encode(value), nodes };
}

export function unpack(packed: Packed): unknown {
  const values: unknown[] = [];
  const decode = (item: unknown): unknown => {
    if (!Array.isArray(item)) return item;
    const index = item[0] as number;
    if (!(index >= 0 && index < values.length)) throw new Error("Broken packed replay");
    return values[index];
  };
  for (const node of packed.nodes) {
    values.push(
      Array.isArray(node)
        ? node.map(decode)
        : Object.fromEntries(
            Object.entries(node as object).map(([key, child]) => [key, decode(child)]),
          ),
    );
  }
  return decode(packed.root);
}

const CARD_DEFAULTS: Required<
  Omit<CardView, "id" | "attachedTo" | "attachments" | "equipped" | "facedown">
> = {
  hidden: false,
  name: "",
  type: null,
  domains: [],
  energyCost: null,
  powerCost: [],
  might: null,
  damage: 0,
  exhausted: false,
  stunned: false,
  buffs: 0,
  keywords: [],
  owner: "p1",
  controller: "p1",
  imageUrl: null,
  token: false,
  tags: [],
  tokenBackdropUrl: null,
  rulesText: [],
  label: "",
};

const RUNE_DEFAULTS: Omit<RuneView, "id"> = {
  domain: null,
  exhausted: false,
  label: "",
  name: "",
  imageUrl: null,
};

const PLAYER_DEFAULTS: Required<Omit<PlayerView, "seat" | "cosmetics">> = {
  isViewer: false,
  title: "",
  points: 0,
  legend: null,
  champion: [],
  base: [],
  runes: [],
  pool: { energy: 0, power: [] } as unknown as PlayerView["pool"],
  hand: [],
  mainDeckCount: 0,
  mainDeck: null,
  runeDeckCount: 0,
  runeDeckCard: null,
  trash: [],
  banishmentCount: 0,
  banishment: [],
};

const BATTLEFIELD_DEFAULTS: Omit<BattlefieldView, "id"> = {
  name: "Battlefield",
  controller: null,
  contestedBy: null,
  status: "uncontrolled",
  statusText: "Uncontrolled",
  note: null,
  showdown: null,
  showdownDetail: null,
  yourUnits: [],
  opponentUnits: [],
  yourMight: null,
  opponentMight: null,
  gear: [],
  facedown: null,
};

const TABLE_DEFAULTS: Omit<TableView, "you" | "opponent"> = {
  viewer: "p1",
  turnNumber: 0,
  turnPlayer: "p1",
  phase: "main",
  turnText: "",
  victoryScore: 8,
  battlefields: [],
};

function card(stored: CardView): CardView {
  const full = { ...CARD_DEFAULTS, ...stored };
  return stored.equipped === undefined ? full : { ...full, equipped: stored.equipped.map(card) };
}

const cards = (list: readonly CardView[]) => list.map(card);
const maybeCard = (stored: CardView | null) => (stored === null ? null : card(stored));

function player(stored: PlayerView): PlayerView {
  const full = { ...PLAYER_DEFAULTS, ...stored };
  return {
    ...full,
    legend: maybeCard(full.legend),
    champion: cards(full.champion),
    base: cards(full.base),
    runes: full.runes.map((rune) => ({ ...RUNE_DEFAULTS, ...rune })),
    hand: cards(full.hand),
    mainDeck: full.mainDeck === null ? null : cards(full.mainDeck),
    trash: cards(full.trash),
    banishment: cards(full.banishment),
  };
}

export function completeTable(stored: TableView): TableView {
  const full = { ...TABLE_DEFAULTS, ...stored };
  return {
    ...full,
    you: player(full.you),
    opponent: player(full.opponent),
    battlefields: full.battlefields.map((item) => {
      const battlefield = { ...BATTLEFIELD_DEFAULTS, ...item };
      return {
        ...battlefield,
        yourUnits: cards(battlefield.yourUnits),
        opponentUnits: cards(battlefield.opponentUnits),
        gear: cards(battlefield.gear),
        facedown: maybeCard(battlefield.facedown),
      };
    }),
  };
}

/** `null` para o que este código não lê: a tela refaz pelas jogadas. */
export function readPackedReplay(packed: unknown): ReaderReplay | null {
  if (typeof packed !== "object" || packed === null) return null;
  try {
    const stored = unpack(packed as Packed) as Partial<ReaderReplay> | null;
    if (stored?.v !== FROZEN_REPLAY_VERSION || !stored.steps?.length) return null;
    return { v: stored.v, marks: stored.marks ?? [], steps: stored.steps };
  } catch {
    return null;
  }
}

export interface Playback {
  readonly timeline: Pick<ReplayTimeline, "status" | "steps" | "marks">;
  readonly frameAt: (step: number, openHands: boolean) => ReplayFrame;
}

/** A linha do tempo e as mesas a partir dos passos guardados, sem refazer nada. */
export function frozenPlayback(stored: ReaderReplay, players: MatchReplay["players"]): Playback {
  return {
    timeline: {
      status: "ok",
      marks: stored.marks,
      steps: stored.steps.map((step, index) => ({
        index,
        turn: step.turn,
        seat: step.seat,
        player: step.seat === null ? null : players[step.seat],
        type: step.type,
        lines: step.lines ?? [],
        score: step.score,
        changesTable: step.changesTable ?? true,
      })),
    },
    frameAt(index, openHands) {
      const step = stored.steps[index];
      if (step === undefined) throw new RangeError(`Replay step ${index} is out of range`);
      return {
        table: completeTable(step.tables[openHands ? 0 : 1]),
        chain: step.chain ?? null,
        winner: step.winner ?? null,
      };
    },
  };
}

/**
 * Troca o nome de assentos nos passos guardados (#1467): o log e a mesa gravam
 * o nome da época. Uma só passada, para dois nicks trocados entre si não se
 * encadearem.
 */
export function renameReaderReplay(
  stored: ReaderReplay,
  renames: ReadonlyMap<string, string>,
): ReaderReplay {
  if (renames.size === 0) return stored;
  const escaped = [...renames.keys()]
    .sort((a, b) => b.length - a.length)
    .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const pattern = new RegExp(
    `(?<![\\p{L}\\p{N}_])(?:${escaped.join("|")})(?![\\p{L}\\p{N}_])`,
    "gu",
  );
  const rename = (value: unknown): unknown => {
    if (typeof value === "string") {
      return value.replace(pattern, (found) => renames.get(found) ?? found);
    }
    if (Array.isArray(value)) return value.map(rename);
    if (typeof value !== "object" || value === null) return value;
    return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, rename(child)]));
  };
  return rename(stored) as ReaderReplay;
}
