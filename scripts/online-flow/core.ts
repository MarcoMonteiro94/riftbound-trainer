/**
 * Núcleo puro do harness online flow (#933): RNG/seed vem de `scripts/play/property`,
 * classificação e escolha determinística de ações entre os dois jogadores, assinatura de
 * estado observável (turno/seq/log/DOM), percentis de latência e o relatório da execução.
 * Sem Playwright aqui: os testes unitários cobrem sem navegador.
 */

import { classifyButton, createRng } from "../play/property";
import type { ButtonKind } from "../play/property";

export type FlowKind = "quick" | "code";
export type FlowRole = "p1" | "p2" | "spectator";
export type ViewportName = "desktop" | "mobile";
export type FlowMode = "greedy" | "random";

export { createRng };

/**
 * Scripts injetados no browser antes da página carregar. São strings (não
 * callbacks) de propósito: rodando pela CLI via `tsx`, o esbuild injeta o
 * helper `__name` dentro das funções nomeadas e o Playwright serializa o
 * callback sem o helper, quebrando com `pageerror: __name is not defined`.
 */
export function onlineInitScripts(wsUrl: string): readonly string[] {
  return [
    `window.__RIFTBOUND_ONLINE_WS_URL__ = ${JSON.stringify(wsUrl)};`,
    `(() => {
  const clickEnter = () => {
    const enter = document.querySelector('[data-testid="match-found-enter"]');
    if (enter !== null && !enter.disabled) enter.click();
  };
  window.setInterval(clickEnter, 25);
  clickEnter();
})();`,
    // O fluxo é de um jogo: o padrão do app é melhor de 3, que não se assiste em andamento (#1488).
    `if (window.localStorage.getItem("riftbound.play.format") === null) {
  window.localStorage.setItem("riftbound.play.format", "bo1");
}`,
  ];
}

export interface FlowCandidate {
  readonly role: FlowRole;
  readonly name: string;
  readonly kind: ButtonKind;
}

export interface FlowAction extends FlowCandidate {
  /** Chave estável (`role|name`): o mesmo nome em assentos diferentes não é repetição. */
  readonly key: string;
}

export function flowActionKey(role: FlowRole, name: string): string {
  return `${role}|${name}`;
}

/** Um botão visível lido do DOM, antes de virar candidato de ação do harness. */
export interface FlowButton {
  readonly name: string;
  readonly inDecision: boolean;
  /** Dentro do cabeçalho da decisão (`sheetControls`: Setup, Minimize/Show decision). */
  readonly inDecisionChrome?: boolean;
  /** Dentro de um dialog que não é a decisão (ex.: drawer Setup). */
  readonly inDialog?: boolean;
  readonly pressed?: boolean;
  readonly disabled?: boolean;
}

/**
 * Chrome do tabuleiro e controles fora do jogo: nunca são ações de partida. Links e cópias
 * (convite, log, watch) também ficam de fora.
 */
const FLOW_CHROME_BUTTON =
  /^(?:Menu|Help|Log|Setup|Concede|Leave|Minimize|Show decision|Close(?: setup| log)?|Cancel\b.*|List|Hide list|Copy\b.*|Invite|Switch seat|Undo|Redo|Key events|Show earlier turns|Show tip\b.*|Dismiss tip|Dismiss|Share|Preview\b.*|Board\b.*)$/i;

function isChromeButton(name: string): boolean {
  return FLOW_CHROME_BUTTON.test(name) || /\blink\b/i.test(name);
}

/**
 * Converte os botões lidos do DOM em candidatos de ação do harness (#970):
 * - exclui chrome do tabuleiro, `sheetControls` da decisão e dialogs alheios (Setup);
 * - ignora botões desabilitados ou já pressionados (`aria-pressed`), para não desfazer toggles;
 * - não escolhe `Auto pay for X` quando o `Select X…` da carta já está pressionado (o caminho
 *   é Confirm play / Play here; o auto pay só repetiria a seleção na UI, #741).
 */
export function flowCandidates(buttons: readonly FlowButton[], role: FlowRole): FlowCandidate[] {
  const pressedSelects = buttons
    .filter((button) => button.pressed === true && button.name.startsWith("Select "))
    .map((button) => button.name);
  const seen = new Set<string>();
  const out: FlowCandidate[] = [];
  for (const button of buttons) {
    if (button.disabled === true || button.pressed === true) continue;
    if (button.inDecisionChrome === true || button.inDialog === true) continue;
    const name = button.name;
    if (name === "" || isChromeButton(name)) continue;
    const autoPay = /^Auto pay for (.+)$/.exec(name);
    if (
      autoPay !== null &&
      pressedSelects.some((label) => label.startsWith(`Select ${autoPay[1]},`))
    ) {
      continue;
    }
    const kind =
      classifyButton(name, button.inDecision) ??
      (/^(Play here:|Hide here:)/.test(name) ? "move" : null);
    if (kind === null || seen.has(name)) continue;
    seen.add(name);
    out.push({ role, name, kind });
  }
  return out;
}

/** Filtra candidatos já marcados como sem progresso no estado atual. */
export function withoutStalled(
  candidates: readonly FlowCandidate[],
  stalled: ReadonlySet<string>,
): FlowCandidate[] {
  if (stalled.size === 0) return [...candidates];
  return candidates.filter(
    (candidate) => !stalled.has(flowActionKey(candidate.role, candidate.name)),
  );
}

const WEIGHTS: Record<FlowMode, Record<ButtonKind, number>> = {
  random: { chain: 1, hand: 4, confirm: 5, decision: 6, move: 4, choose: 5, other: 1 },
  greedy: { chain: 0, hand: 8, confirm: 12, decision: 12, move: 6, choose: 12, other: 1 },
};

/**
 * Escolhe deterministicamente a próxima ação da partida inteira (os dois assentos são a mesma
 * "mão"). `greedy` joga cartas/confirma/escolhe antes de passar a vez; evita repetir a mesma
 * tecla role+name duas vezes seguidas e cai para a ação de chain quando ela é tudo o que há.
 */
export function chooseFlowAction(
  candidates: readonly FlowCandidate[],
  mode: FlowMode,
  rng: () => number,
  recent: readonly string[],
): FlowAction | null {
  const seen = new Set<string>();
  const actions: FlowAction[] = [];
  for (const candidate of candidates) {
    const key = flowActionKey(candidate.role, candidate.name);
    if (seen.has(key)) continue;
    seen.add(key);
    actions.push({ ...candidate, key });
  }
  if (actions.length === 0) return null;
  const repeated = (action: FlowAction): boolean =>
    recent.length >= 2 && recent.slice(-2).every((key) => key === action.key);
  const pool =
    mode === "greedy"
      ? actions.filter((action) => action.kind !== "chain" && !repeated(action))
      : actions;
  const chains = actions.filter((action) => action.kind === "chain");
  const usable = pool.length > 0 ? pool : chains.length > 0 ? chains : actions;
  const weights = usable.map((action) => (pool.length > 0 ? WEIGHTS[mode][action.kind] : 1));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  if (total <= 0) return usable[0] ?? null;
  let roll = rng() * total;
  for (let index = 0; index < usable.length; index += 1) {
    roll -= weights[index]!;
    if (roll < 0) return usable[index]!;
  }
  return usable[usable.length - 1]!;
}

/** Partes observáveis lidas da tela (valores da UI, nunca estado do engine). */
export interface StateParts {
  readonly url: string;
  readonly seq: string | null;
  readonly status: string | null;
  readonly turn: string;
  readonly logLength: number;
  readonly logTail: string;
  readonly buttons: readonly string[];
  readonly decision: string;
  readonly selected: string;
}

/** Assinatura compacta do que o jogador vê: muda quando turno, seq, log ou DOM mudam. */
export function stateSignature(parts: StateParts): string {
  return [
    parts.url,
    parts.seq ?? "",
    parts.status ?? "",
    parts.turn,
    String(parts.logLength),
    parts.logTail,
    parts.buttons.join("\u0001"),
    parts.decision,
    parts.selected,
  ].join("\u0002");
}

/**
 * Mensagem de erro fatal de um frame servidor→cliente, ou null quando o frame
 * não é erro ou é uma rejeição recuperável (#1081). `rejected` com `stale_seq`
 * é a rejeição normal de dois assentos agindo no mesmo seq (ex.: mulligan
 * simultâneo, #1030): a extensão `retry` do cliente reenvia o mesmo intent com
 * o seq novo. O harness não pode tratar isso como erro fatal; se o retry não
 * progredir, o passo seguinte falha por falta de progresso/dead-end.
 */
export function serverFrameError(frame: unknown): string | null {
  if (typeof frame !== "object" || frame === null) return null;
  const record = frame as {
    readonly type?: unknown;
    readonly code?: unknown;
    readonly message?: unknown;
    readonly seq?: unknown;
  };
  if (record.type !== "error" && record.type !== "rejected") return null;
  if (record.type === "rejected" && record.code === "stale_seq") return null;
  return `ws ${record.type}: ${String(record.code ?? "")} ${String(record.message ?? "")} seq=${String(record.seq ?? "")}`;
}

export interface LatencySummary {
  readonly count: number;
  readonly p50: number;
  readonly p95: number;
  readonly max: number;
}

/** Percentil por posto mais próximo (nearest-rank) sobre os valores em ms. */
export function summarizeLatencies(samples: readonly number[]): LatencySummary {
  if (samples.length === 0) return { count: 0, p50: 0, p95: 0, max: 0 };
  const sorted = [...samples].sort((a, b) => a - b);
  const at = (percent: number): number => {
    const rank = Math.max(1, Math.ceil((percent / 100) * sorted.length));
    return Math.round(sorted[Math.min(sorted.length - 1, rank - 1)]!);
  };
  return {
    count: sorted.length,
    p50: at(50),
    p95: at(95),
    max: Math.round(sorted[sorted.length - 1]!),
  };
}

export type FlowHangKind =
  | "no-progress"
  | "dead-end"
  | "overlay-blocked"
  | "click-failed"
  | "console-error"
  | "ws-error"
  | "lobby-stalled"
  | "setup-stalled"
  | "spectator-stalled"
  | "internal-error";

export interface FlowHang {
  readonly kind: FlowHangKind;
  readonly step: number;
  readonly action: string | null;
  readonly role: FlowRole | null;
  readonly url: string;
  readonly seq: string | null;
  readonly turn: string | null;
  readonly detail: string;
  readonly stateBefore: string | null;
  readonly stateAfter: string | null;
  readonly visibleDialogs: readonly string[];
}

export interface FlowMatchRoles {
  readonly p1: ViewportName;
  readonly p2: ViewportName;
  readonly spectator: boolean;
}

export interface FlowArtifacts {
  readonly dir: string;
  readonly log: string;
  readonly screenshots: readonly string[];
  readonly traces: readonly string[];
  readonly finalScreenshots: readonly string[];
  readonly serverLog: string | null;
}

export interface FlowMatchResult {
  readonly flow: FlowKind;
  readonly run: number;
  readonly seed: number;
  readonly roles: FlowMatchRoles;
  readonly status: "completed" | "failed";
  readonly endedBy: "finished" | "concede" | "hang";
  readonly durationMs: number;
  readonly setupSteps: number;
  readonly actions: number;
  readonly latencies: LatencySummary;
  readonly latencySamplesMs: readonly number[];
  readonly hang: FlowHang | null;
  readonly errors: readonly string[];
  readonly artifacts: FlowArtifacts;
}

export interface FlowReportMeta {
  readonly baseUrl: string;
  readonly wsUrl: string;
  readonly seed: number;
  readonly maxActions: number;
  readonly actionTimeoutMs: number;
  readonly stallTimeoutMs: number;
  readonly spectator: boolean;
  readonly fixturePort: number | null;
  readonly startedAt: string;
}

export interface FlowReport {
  readonly startedAt: string;
  readonly durationMs: number;
  readonly baseUrl: string;
  readonly wsUrl: string;
  readonly fixturePort: number | null;
  readonly params: {
    readonly seed: number;
    readonly maxActions: number;
    readonly actionTimeoutMs: number;
    readonly stallTimeoutMs: number;
    readonly spectator: boolean;
  };
  readonly completedMatches: number;
  readonly failedMatches: number;
  readonly latencies: LatencySummary;
  readonly matches: readonly FlowMatchResult[];
  readonly hangs: readonly (FlowHang & { readonly flow: FlowKind; readonly run: number })[];
}

export function buildFlowReport(
  matches: readonly FlowMatchResult[],
  meta: FlowReportMeta,
  durationMs: number,
): FlowReport {
  const hangs = matches.flatMap((match) =>
    match.hang === null ? [] : [{ ...match.hang, flow: match.flow, run: match.run }],
  );
  return {
    startedAt: meta.startedAt,
    durationMs,
    baseUrl: meta.baseUrl,
    wsUrl: meta.wsUrl,
    fixturePort: meta.fixturePort,
    params: {
      seed: meta.seed,
      maxActions: meta.maxActions,
      actionTimeoutMs: meta.actionTimeoutMs,
      stallTimeoutMs: meta.stallTimeoutMs,
      spectator: meta.spectator,
    },
    completedMatches: matches.filter((match) => match.status === "completed").length,
    failedMatches: matches.filter((match) => match.status === "failed").length,
    latencies: summarizeLatencies(matches.flatMap((match) => match.latencySamplesMs)),
    matches,
    hangs,
  };
}

function formatDuration(ms: number): string {
  return `${(ms / 1000).toFixed(1)}s`;
}

export function formatFlowReport(report: FlowReport): string {
  const lines: string[] = [
    "Online flow report",
    `base: ${report.baseUrl} · ws: ${report.wsUrl}${report.fixturePort === null ? "" : ` · own server port ${report.fixturePort}`}`,
    `matches: ${report.completedMatches} completed, ${report.failedMatches} failed · duration ${formatDuration(report.durationMs)}`,
    `latencies: n=${report.latencies.count} · p50=${report.latencies.p50}ms · p95=${report.latencies.p95}ms · max=${report.latencies.max}ms`,
  ];
  for (const match of report.matches) {
    const roles = `${match.roles.p1} vs ${match.roles.p2}${match.roles.spectator ? " + spectator" : ""}`;
    lines.push(
      `- ${match.flow} #${match.run} (${roles}): ${match.status} (${match.endedBy}) · ${match.actions} actions · ${match.setupSteps} setup · ${formatDuration(match.durationMs)} · p50=${match.latencies.p50}ms p95=${match.latencies.p95}ms`,
    );
  }
  if (report.hangs.length === 0) {
    lines.push("hangs: none");
  } else {
    lines.push(`hangs: ${report.hangs.length}`);
    for (const hang of report.hangs) {
      const action = hang.action === null ? "" : ` · action "${hang.action}"`;
      const role = hang.role === null ? "" : ` · role ${hang.role}`;
      lines.push(
        `- ${hang.flow} #${hang.run}${role} · step ${hang.step}${action} · ${hang.kind} · url ${hang.url} · seq ${hang.seq ?? "?"} · turn ${hang.turn ?? "?"} · ${hang.detail}`,
      );
    }
  }
  return lines.join("\n");
}
