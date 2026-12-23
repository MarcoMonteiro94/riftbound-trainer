/**
 * Formato do painel de evolução (#1319) que a rota entrega à tela. Só tipos: a
 * tela importa daqui com `import type`, e nenhum texto entra no JavaScript
 * público. Os nomes de campo sobrevivem à minificação, então também são neutros.
 */

export type Tone = "up" | "down" | "flat" | "none";

/** Mudança em pontos percentuais, com a margem de 95%. */
export interface Change {
  readonly value: number;
  readonly low: number;
  readonly high: number;
  readonly tone: Tone;
  /** "+21", já com sinal. */
  readonly text: string;
  /** "+13 to +29". */
  readonly range: string;
}

/** Taxa de vitórias em %, com a margem de 95%. */
export interface Rate {
  readonly value: number;
  readonly low: number;
  readonly high: number;
  /** Medição incompleta: desenhada vazada. */
  readonly hollow: boolean;
}

export interface Banner {
  readonly kind: "ruler" | "older" | "incomplete";
  readonly strong: string;
  readonly text: string;
  readonly link: { readonly label: string; readonly ruler: string | null } | null;
}

export interface Fact {
  readonly label: string;
  readonly value: string;
  readonly warn: boolean;
}

export interface RoundPoint {
  readonly date: string;
  readonly rate: number;
  readonly low: number;
  readonly high: number;
  readonly decks: number;
  readonly complete: boolean;
}

export interface BotTile {
  readonly bot: string;
  /** `null`: o bot nunca foi medido. */
  readonly rate: Rate | null;
  /** `null` sem comparação. */
  readonly change: (Change & { readonly margin: string }) | null;
  /** Uma posição por data de `roundDates`; `null`: bot sem medição na rodada. */
  readonly points: readonly (RoundPoint | null)[];
  readonly notes: readonly string[];
  readonly warn: boolean;
}

export interface WhatChanged {
  readonly kind: "deck" | "weights" | "rollback";
  readonly label: string;
  readonly items: readonly {
    readonly name: string | null;
    readonly from: string;
    readonly to: string;
    readonly fromArt: string | null;
    readonly toArt: string | null;
  }[];
}

export interface VersionEntry {
  readonly label: string;
  readonly date: string | null;
  readonly chip: {
    readonly tone: Tone | "muted" | "dashed";
    readonly text: string;
  };
  readonly what: WhatChanged | null;
  readonly note: string | null;
  readonly result: string | null;
}

export interface BotRow {
  readonly bot: string;
  readonly start: string | null;
  readonly now: string | null;
  readonly rate: Rate | null;
}

export interface Detail {
  readonly versions: readonly VersionEntry[];
  readonly footnote: string | null;
  readonly showNow: boolean;
  readonly bots: readonly BotRow[];
  readonly points: {
    readonly latest: string | null;
    readonly series: readonly { readonly date: string; readonly value: number }[];
    readonly empty: string | null;
    readonly note: string;
  };
}

export interface Row {
  readonly id: string;
  readonly nick: string;
  readonly art: string | null;
  readonly sub: string;
  readonly tone: Tone;
  readonly change: Change | null;
  readonly rate: Rate | null;
  readonly main: string;
  readonly small: string;
  readonly detail: Detail;
}

export interface Section {
  readonly key: "up" | "down" | "flat" | "same" | "unmeasured" | "start";
  readonly title: string;
  /** Quantas linhas aparecem antes de "Show …"; 0 começa fechada. */
  readonly initial: number;
  readonly rows: readonly Row[];
}

export interface ReadyView {
  readonly state: "ready";
  readonly banner: Banner | null;
  readonly verdict: {
    readonly title: string;
    readonly body: string;
    readonly change: Change | null;
    /** Meia largura da escala da barra, em pontos. */
    readonly limit: number;
    readonly notes: readonly string[];
  };
  readonly facts: readonly Fact[];
  /** `false`: uma medição só (ou nenhuma comparável): taxas em vez de mudanças. */
  readonly compared: boolean;
  readonly botsNote: string;
  readonly tiles: readonly BotTile[];
  readonly roundDates: readonly string[];
  readonly list: {
    readonly title: string;
    readonly note: string;
    readonly none: string | null;
    readonly limit: number;
    readonly sections: readonly Section[];
  };
}

export interface EmptyView {
  readonly state: "empty";
  readonly title: string;
  readonly body: string;
  readonly command: string;
  readonly note: string;
}

export type EvolutionView = ReadyView | EmptyView;
