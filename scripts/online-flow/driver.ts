/**
 * Driver do harness online flow (#933): dois contextos de jogador (desktop/mobile) + espectador
 * opcional, entrando por Quick match ou sala por código, escolhendo ações legais de forma
 * determinística/por seed pela UI real (sem estado injetado). A cada clique mede progresso e a
 * latência ação→efeito; se nada mudar em Xms, se um overlay bloquear o clique, se faltar ação
 * (dead-end) ou surgir erro de console/WS, coleta URL/seq/screenshot/trace/log e falha com um
 * relatório claro do travamento.
 */

import fs from "node:fs";
import path from "node:path";
import {
  devices,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
} from "@playwright/test";
import { authStatePath } from "../play/auth-state";
import { serveCardArt } from "../play/driver";
import {
  chooseFlowAction,
  createRng,
  flowActionKey,
  flowCandidates,
  serverFrameError,
  stateSignature,
  summarizeLatencies,
  withoutStalled,
  type FlowButton,
  type FlowCandidate,
  type FlowHang,
  type FlowHangKind,
  type FlowKind,
  type FlowMatchResult,
  type FlowMode,
  type FlowRole,
  type StateParts,
  type ViewportName,
} from "./core";

export interface FlowRunOptions {
  readonly flow: FlowKind;
  readonly run: number;
  readonly baseUrl: string;
  readonly wsUrl: string;
  readonly seed: number;
  readonly p1: ViewportName;
  readonly p2: ViewportName;
  readonly spectator: boolean;
  readonly maxActions: number;
  readonly actionTimeoutMs: number;
  readonly stallTimeoutMs: number;
  readonly mode?: FlowMode;
  readonly artifactDir: string;
  readonly serverLogs?: () => string;
  readonly deckP1?: string;
  readonly deckP2?: string;
}

interface WatchedError {
  readonly kind: "console-error" | "ws-error";
  readonly role: FlowRole;
  readonly message: string;
}

interface PlayerSession {
  readonly role: FlowRole;
  readonly viewport: ViewportName;
  readonly context: BrowserContext;
  readonly page: Page;
  readonly tracing: boolean;
  markClosing(): void;
}

class StepFailure extends Error {
  constructor(
    readonly kind: FlowHangKind,
    readonly detail: string,
    readonly role?: FlowRole,
  ) {
    super(`${kind}: ${detail}`);
  }
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const visible = (locator: Locator) => locator.isVisible().catch(() => false);
/**
 * Checagem de `isEnabled` com timeout curto: o default do Playwright (30 s) fica
 * esperando o elemento reaparecer se ele sumir entre `isVisible` e `isEnabled`
 * (ex.: o prompt de mulligan sai da tela quando o estado do oponente chega),
 * travando o loop de setup por 30 s mesmo com a próxima ação já disponível.
 */
const enabled = (locator: Locator) => locator.isEnabled({ timeout: 250 }).catch(() => false);

function firstLine(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.split("\n")[0] ?? "unknown error";
}

function mobileDefaults(viewport: ViewportName) {
  if (viewport === "mobile") {
    const device = devices["Pixel 7"];
    return {
      viewport: { width: 390, height: 844 },
      userAgent: device.userAgent,
      deviceScaleFactor: device.deviceScaleFactor,
      isMobile: device.isMobile,
      hasTouch: device.hasTouch,
    };
  }
  return {
    viewport: { width: 1440, height: 900 },
    isMobile: false,
    hasTouch: false,
    deviceScaleFactor: 1,
  };
}

/** Assinatura combinada dos dois assentos (o progresso pode aparecer em qualquer um deles). */
let lastReadError: string | null = null;

async function readPartsSafe(page: Page): Promise<StateParts | null> {
  try {
    return await page.evaluate(() => {
      const table = document.querySelector<HTMLElement>('[data-testid="match-table"]');
      const header =
        document.querySelector('[data-testid="match-header"]') ?? document.querySelector("header");
      const log = document.querySelector<HTMLElement>('[data-testid="turn-log"]');
      const logText = String(log?.textContent ?? "")
        .replace(/\s+/g, " ")
        .trim();
      const buttons: string[] = [];
      for (const element of document.querySelectorAll<HTMLElement>('button, [role="button"]')) {
        if (
          typeof element.checkVisibility === "function" &&
          !element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
        ) {
          continue;
        }
        const rect = element.getBoundingClientRect();
        if (rect.width < 2 || rect.height < 2) continue;
        const name = String(element.getAttribute("aria-label") ?? element.textContent ?? "")
          .replace(/\s+/g, " ")
          .trim();
        if (name === "") continue;
        const disabled =
          (element as HTMLButtonElement).disabled ||
          element.getAttribute("aria-disabled") === "true";
        const pressed =
          element.getAttribute("aria-pressed") === "true" ||
          element.getAttribute("data-selected") === "true";
        buttons.push(`${disabled ? "~" : "+"}${pressed ? "*" : ""}${name}`);
      }
      const decision = String(
        document.querySelector<HTMLElement>('[data-testid="decision"]')?.textContent ?? "",
      )
        .replace(/\s+/g, " ")
        .trim();
      const picked: string[] = [];
      for (const element of document.querySelectorAll<HTMLElement>(
        '[aria-pressed="true"], [data-selected="true"]',
      )) {
        const label = String(
          element.getAttribute("aria-label") ??
            element.querySelector("[aria-label]")?.getAttribute("aria-label") ??
            element.textContent ??
            "",
        )
          .replace(/\s+/g, " ")
          .trim();
        if (label !== "" && !picked.includes(label)) picked.push(label.slice(0, 120));
      }
      return {
        url: `${location.pathname}${location.search}`,
        seq: table?.getAttribute("data-seq") ?? null,
        status: table?.getAttribute("data-status") ?? null,
        turn: String(header?.textContent ?? "")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 180),
        logLength: logText.length,
        logTail: logText.slice(-160),
        buttons: buttons.slice(0, 200),
        decision: decision.slice(0, 240),
        selected: picked.join(" | ").slice(0, 300),
      };
    });
  } catch (error) {
    lastReadError = error instanceof Error ? error.message : String(error);
    return null;
  }
}

async function visibleDialogs(page: Page): Promise<string[]> {
  try {
    return await page.evaluate(() => {
      const selectors = [
        '[role="dialog"]',
        '[data-testid="decision"]',
        '[data-testid="game-result"]',
        '[data-testid="battlefield-pick"]',
        '[data-testid="mulligan"]',
        '[data-testid="turn-order-pick"]',
      ];
      const found: string[] = [];
      for (const selector of selectors) {
        for (const element of document.querySelectorAll<HTMLElement>(selector)) {
          if (
            typeof element.checkVisibility === "function" &&
            !element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
          ) {
            continue;
          }
          const rect = element.getBoundingClientRect();
          if (rect.width < 2 || rect.height < 2) continue;
          const text = String(element.textContent ?? "")
            .replace(/\s+/g, " ")
            .trim();
          if (text === "" || text === "No decision pending.") continue;
          const entry = `[${selector}] ${text.slice(0, 140)}`;
          if (!found.includes(entry)) found.push(entry);
        }
      }
      return found.slice(0, 8);
    });
  } catch {
    return [];
  }
}

async function collectCandidates(page: Page, role: FlowRole): Promise<FlowCandidate[]> {
  let raw: FlowButton[];
  try {
    raw = await page.evaluate(() => {
      const found: FlowButton[] = [];
      for (const element of document.querySelectorAll<HTMLElement>('button, [role="button"]')) {
        if (
          typeof element.checkVisibility === "function" &&
          !element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
        ) {
          continue;
        }
        const rect = element.getBoundingClientRect();
        if (rect.width < 2 || rect.height < 2) continue;
        const name = (element.getAttribute("aria-label") ?? element.textContent ?? "")
          .trim()
          .replace(/\s+/g, " ");
        if (name === "") continue;
        const decision = element.closest('[data-testid="decision"]');
        const head = decision?.firstElementChild ?? null;
        const dialog = element.closest('[role="dialog"]');
        const disabled =
          (element as HTMLButtonElement).disabled ||
          element.getAttribute("aria-disabled") === "true";
        const pressed =
          element.getAttribute("aria-pressed") === "true" ||
          element.getAttribute("data-selected") === "true";
        found.push({
          name,
          inDecision: decision !== null,
          inDecisionChrome: head !== null && head.contains(element),
          inDialog: dialog !== null && dialog.getAttribute("data-testid") !== "decision",
          pressed,
          disabled,
        });
      }
      return found;
    });
  } catch {
    return [];
  }
  return flowCandidates(raw, role);
}

/** Fecha um dialog de Setup aberto por engano (o harness nunca deve escolher o botão Setup). */
async function closeAccidentalSetup(page: Page): Promise<boolean> {
  const close = page.getByRole("button", { name: "Close setup", exact: true }).first();
  if (!(await visible(close))) return false;
  try {
    await close.click({ timeout: 2_000 });
  } catch {
    await page.keyboard.press("Escape").catch(() => {});
  }
  return true;
}

async function blockerAt(locator: Locator): Promise<string | null> {
  const box = await locator.boundingBox().catch(() => null);
  if (box === null) return null;
  try {
    const info = await locator.evaluate(
      (target, point) => {
        const element = document.elementFromPoint(point.x, point.y) as HTMLElement | null;
        if (element === null) return { covered: false, info: "" };
        if (target === element || target.contains(element)) return { covered: false, info: "" };
        const testId = element.getAttribute("data-testid");
        const label = String(element.getAttribute("aria-label") ?? element.textContent ?? "")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 100);
        return {
          covered: true,
          info: `${element.tagName.toLowerCase()}${testId ? `[data-testid="${testId}"]` : ""}${label ? ` "${label}"` : ""}`,
        };
      },
      { x: box.x + box.width / 2, y: box.y + box.height / 2 },
    );
    return info.covered ? info.info : null;
  } catch {
    return null;
  }
}

export async function runFlowMatch(
  browser: Browser,
  options: FlowRunOptions,
): Promise<FlowMatchResult> {
  fs.mkdirSync(options.artifactDir, { recursive: true });
  const logPath = path.join(options.artifactDir, `flow-${options.flow}-${options.run}.log`);
  fs.writeFileSync(logPath, "");
  const startedAt = Date.now();
  const log = (message: string): void => {
    const line = `[+${String(Date.now() - startedAt).padStart(6, "0")}ms] ${message}`;
    try {
      fs.appendFileSync(logPath, `${line}\n`);
    } catch {
      // best effort
    }
  };

  const sessions: PlayerSession[] = [];
  const watchedErrors: WatchedError[] = [];
  const artifactScreenshots: string[] = [];
  const artifactTraces: string[] = [];
  const artifactFinals: string[] = [];
  let serverLog: string | null = null;
  let sessionsClosed = false;

  const state = {
    phase: "lobby" as "lobby" | "setup" | "playing" | "done",
    clickCount: 0,
    setupSteps: 0,
    actions: 0,
    lastAction: null as string | null,
    lastRole: null as FlowRole | null,
    stateBefore: null as string | null,
    stateAfter: null as string | null,
    recent: [] as string[],
    latencySamplesMs: [] as number[],
  };

  const roleSession = (role: FlowRole): PlayerSession => {
    const found = sessions.find((session) => session.role === role);
    if (found === undefined) throw new StepFailure("internal-error", `Session ${role} is not open`);
    return found;
  };

  const playerSessions = (): PlayerSession[] =>
    sessions.filter((session) => session.role === "p1" || session.role === "p2");

  const recordError = (kind: WatchedError["kind"], role: FlowRole, message: string): void => {
    watchedErrors.push({ kind, role, message: message.slice(0, 500) });
    log(`error [${role}] ${kind}: ${message.slice(0, 300)}`);
  };

  const formatError = (error: WatchedError): string => `[${error.role}] ${error.message}`;

  const throwIfErrors = (): void => {
    if (watchedErrors.length === 0) return;
    const first = watchedErrors[0]!;
    const detail =
      watchedErrors.length === 1
        ? formatError(first)
        : `${watchedErrors
            .slice(0, 3)
            .map(formatError)
            .join(" ; ")}${watchedErrors.length > 3 ? ` (+${watchedErrors.length - 3})` : ""}`;
    throw new StepFailure(first.kind, detail, first.role);
  };

  const openSession = async (role: FlowRole, viewport: ViewportName): Promise<PlayerSession> => {
    const context = await browser.newContext({
      ...mobileDefaults(viewport),
      baseURL: options.baseUrl,
      storageState: authStatePath(role === "p2" ? "second" : "default"),
    });
    await context.addInitScript((wsUrl) => {
      (window as unknown as { __RIFTBOUND_ONLINE_WS_URL__?: string }).__RIFTBOUND_ONLINE_WS_URL__ =
        wsUrl;
    }, options.wsUrl);
    await context.addInitScript(() => {
      const clickEnter = () => {
        const enter = document.querySelector<HTMLButtonElement>(
          '[data-testid="match-found-enter"]',
        );
        if (enter !== null && !enter.disabled) enter.click();
      };
      window.setInterval(clickEnter, 25);
      clickEnter();
    });
    let tracing = false;
    try {
      await context.tracing.start({ screenshots: true, snapshots: true, sources: false });
      tracing = true;
    } catch {
      tracing = false;
    }
    const page = await context.newPage();
    let closing = false;
    const session: PlayerSession = {
      role,
      viewport,
      context,
      page,
      tracing,
      markClosing: () => {
        closing = true;
      },
    };
    sessions.push(session);
    page.on("console", (message) => {
      if (message.type() === "error") {
        recordError("console-error", role, `console: ${message.text()}`);
      }
    });
    page.on("pageerror", (error) => {
      recordError("console-error", role, `pageerror: ${error.message}`);
    });
    page.on("websocket", (socket) => {
      socket.on("socketerror", (error) => {
        if (!closing) recordError("ws-error", role, `ws error: ${String(error)}`);
      });
      socket.on("close", () => {
        if (!closing && state.phase === "playing") {
          recordError("ws-error", role, `ws closed during match: ${socket.url()}`);
        }
      });
      socket.on("framereceived", (frame) => {
        const payload = frame.payload;
        const text = typeof payload === "string" ? payload : Buffer.from(payload).toString("utf8");
        if (!text.startsWith("{")) return;
        try {
          const error = serverFrameError(JSON.parse(text));
          if (error !== null) recordError("ws-error", role, error);
        } catch {
          // non-JSON frame: ignore
        }
      });
    });
    await serveCardArt(page);
    return session;
  };

  const currentSignature = async (): Promise<string> => {
    const players = playerSessions();
    const parts = await Promise.all(players.map((session) => readPartsSafe(session.page)));
    if (parts.some((part) => part === null)) {
      await sleep(60);
      const retry = await Promise.all(players.map((session) => readPartsSafe(session.page)));
      if (retry.some((part) => part === null)) {
        const failed = retry
          .map((part, index) => (part === null ? players[index]!.role : null))
          .filter((role): role is FlowRole => role !== null)
          .join(",");
        throw new StepFailure(
          "internal-error",
          `Could not read the observable state of the table (${failed}): ${lastReadError ?? "unknown error"}`,
        );
      }
      return retry
        .map((part, index) => `${players[index]!.role}:${stateSignature(part!)}`)
        .join("\u0003");
    }
    return parts
      .map((part, index) => `${players[index]!.role}:${stateSignature(part!)}`)
      .join("\u0003");
  };

  const safeSignature = async (): Promise<string | null> => {
    try {
      return await currentSignature();
    } catch {
      return null;
    }
  };

  const waitUntil = async (
    check: () => Promise<boolean | null | undefined>,
    timeoutMs: number,
  ): Promise<boolean> => {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      throwIfErrors();
      if (await check()) return true;
      if (Date.now() >= deadline) return false;
      await sleep(70);
    }
  };

  const waitVisible = async (
    locator: Locator,
    timeoutMs: number,
    kind: FlowHangKind,
    detail: string,
    role?: FlowRole,
  ): Promise<void> => {
    const ok = await waitUntil(() => visible(locator.first()), timeoutMs);
    if (!ok) throw new StepFailure(kind, `${detail} (after ${timeoutMs}ms)`, role);
  };

  const waitUrl = async (
    page: Page,
    pattern: RegExp,
    timeoutMs: number,
    kind: FlowHangKind,
    detail: string,
  ): Promise<void> => {
    const ok = await waitUntil(async () => pattern.test(page.url()), timeoutMs);
    if (!ok) throw new StepFailure(kind, `${detail} (after ${timeoutMs}ms; at ${page.url()})`);
  };

  const waitForSignature = async (before: string, timeoutMs: number): Promise<string | null> => {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      throwIfErrors();
      const now = await safeSignature();
      if (now !== null && now !== before) return now;
      if (Date.now() >= deadline) return null;
      await sleep(60);
    }
  };

  const recordLatency = (started: number): number => {
    const latency = Math.max(0, Date.now() - started);
    state.latencySamplesMs.push(latency);
    return latency;
  };

  /**
   * Depois do primeiro sinal de mudança (que pode ser só a seleção local limpando), espera a
   * assinatura ficar parada por `quietMs` para o snapshot/ack do servidor chegar antes do
   * próximo passo — evita clicar numa carta que já saiu da mão no meio da atualização.
   */
  const waitQuiet = async (quietMs: number, maxMs: number): Promise<string | null> => {
    const deadline = Date.now() + maxMs;
    let last = await safeSignature();
    let stableSince = Date.now();
    while (Date.now() < deadline) {
      throwIfErrors();
      await sleep(25);
      const now = await safeSignature();
      if (now !== last) {
        last = now;
        stableSince = Date.now();
        continue;
      }
      if (Date.now() - stableSince >= quietMs) return last;
    }
    return last;
  };

  /**
   * Tira o mouse de cima do tabuleiro (para um preview de hover não abrir no meio do clique) e
   * fecha um preview aberto por engano, para o clique seguinte não ser bloqueado/contaminado.
   */
  const parkAndDismissPreviews = async (page: Page): Promise<void> => {
    await page.mouse.move(2, 2).catch(() => {});
    const preview = page.locator('[aria-label*="large preview" i]').first();
    if (!(await preview.isVisible().catch(() => false))) return;
    await page.keyboard.press("Escape").catch(() => {});
    await waitUntil(async () => !(await preview.isVisible().catch(() => false)), 500);
  };

  /** Ações que dependem da carta/unidade selecionada (não limpar a seleção antes de clicar). */
  const KEEPS_SELECTION =
    /^(?:Confirm play|Play here:|Move here:|Hide here:|Hide card|Choose runes|Equip$|Auto pay for |Confirm target|Show decision$)/;

  /** Ações que só mudam estado local da UI e não esperam ack do servidor. */
  const LOCAL_ONLY_ACTION =
    /^(?:Select \b|View \b|Move (?!here:)|Choose \b|Auto-assign$|Show decision$|Mode \d|More: |Less: |Less damage to |More damage to )/;

  /**
   * Um nome acessível pode repetir (duas unidades iguais com o mesmo botão "Move X"); prefere
   * a ocorrência cujo centro não está coberto por outra carta da mesa.
   */
  const pickClickableLocator = async (page: Page, name: string): Promise<Locator> => {
    const matches = await page.getByRole("button", { name, exact: true }).all();
    let fallback: Locator | null = null;
    for (const candidate of matches) {
      if (!(await visible(candidate))) continue;
      fallback ??= candidate;
      if ((await blockerAt(candidate)) === null) return candidate;
    }
    return fallback ?? page.getByRole("button", { name, exact: true }).first();
  };

  const readSeqs = async (): Promise<string> => {
    try {
      const seqs = await Promise.all(
        playerSessions().map((session) =>
          session.page.evaluate(
            () =>
              document.querySelector<HTMLElement>('[data-testid="match-table"]')?.dataset.seq ?? "",
          ),
        ),
      );
      return seqs.join("|");
    } catch {
      return "";
    }
  };

  const clickWithProgress = async (input: {
    readonly role: FlowRole;
    readonly name: string;
    readonly locator: Locator;
    readonly kind: "setup" | "game" | "finish";
    readonly key?: string;
    /** Clique sem progresso vira "stalled" em vez de falhar na hora (o caller troca de ação). */
    readonly allowStall?: boolean;
  }): Promise<"changed" | "stalled"> => {
    throwIfErrors();
    const session = roleSession(input.role);
    await parkAndDismissPreviews(session.page);
    if (input.kind === "game" && !KEEPS_SELECTION.test(input.name)) {
      // Limpa seleção/modo antigo para a barra de ação ou o overlay "Play here" não cobrir o alvo.
      await session.page.keyboard.press("Escape").catch(() => {});
      await sleep(30);
    }
    const before = await currentSignature();
    const beforeSeq = await readSeqs();
    state.clickCount += 1;
    state.lastAction = input.name;
    state.lastRole = input.role;
    state.stateBefore = before;
    state.stateAfter = null;
    log(`step ${state.clickCount} ${input.role} click "${input.name}" [${input.kind}]`);
    const started = Date.now();
    try {
      await input.locator.click({
        timeout: Math.max(500, Math.min(options.actionTimeoutMs, 5000)),
      });
      await session.page.mouse.move(2, 2).catch(() => {});
    } catch (error) {
      await session.page.mouse.move(2, 2).catch(() => {});
      const preview = session.page.locator('[aria-label*="large preview" i]').first();
      if (await preview.isVisible().catch(() => false)) {
        await session.page.keyboard.press("Escape").catch(() => {});
        await waitUntil(async () => !(await preview.isVisible().catch(() => false)), 500);
      }
      await sleep(150);
      const afterFailure = await safeSignature();
      if (afterFailure !== null && afterFailure !== before) {
        state.stateAfter = afterFailure;
        const latency = recordLatency(started);
        if (input.kind === "setup") state.setupSteps += 1;
        if (input.kind === "game") state.actions += 1;
        log(`   -> raced but changed in ${latency}ms: ${firstLine(error)}`);
        return "changed";
      }
      const stillThere = await input.locator.isVisible().catch(() => false);
      if (stillThere) {
        const blocker = await blockerAt(input.locator);
        if (blocker !== null) {
          throw new StepFailure(
            "overlay-blocked",
            `"${input.name}" click was blocked by ${blocker}`,
            input.role,
          );
        }
        throw new StepFailure(
          "click-failed",
          `"${input.name}" click failed: ${firstLine(error)}`,
          input.role,
        );
      }
      const progressed = await waitForSignature(before, options.actionTimeoutMs);
      if (progressed !== null) {
        state.stateAfter = progressed;
        const latency = recordLatency(started);
        if (input.kind === "setup") state.setupSteps += 1;
        if (input.kind === "game") state.actions += 1;
        log(`   -> disappeared but changed in ${latency}ms: ${firstLine(error)}`);
        return "changed";
      }
      throw new StepFailure(
        "click-failed",
        `"${input.name}" click failed and the page vanished without progress: ${firstLine(error)}`,
        input.role,
      );
    }
    const after = await waitForSignature(before, options.actionTimeoutMs);
    if (after === null) {
      state.stateAfter = await safeSignature();
      if (input.allowStall === true) {
        log(
          `   -> no progress within ${options.actionTimeoutMs}ms; skipping "${input.name}" on ${input.role}`,
        );
        return "stalled";
      }
      throw new StepFailure(
        "no-progress",
        `"${input.name}" on ${input.role} did not change turn/seq/log/DOM within ${options.actionTimeoutMs}ms`,
        input.role,
      );
    }
    state.stateAfter = after;
    const latency = recordLatency(started);
    if (input.kind === "setup") state.setupSteps += 1;
    if (input.kind === "game") {
      state.actions += 1;
      if (input.key !== undefined) {
        state.recent.push(input.key);
        if (state.recent.length > 8) state.recent.shift();
      }
    }
    log(`   -> changed in ${latency}ms`);
    if (input.kind === "game" && !LOCAL_ONLY_ACTION.test(input.name)) {
      const seqDeadline = Date.now() + Math.min(options.actionTimeoutMs, 500);
      let sawSeq = false;
      while (Date.now() < seqDeadline) {
        throwIfErrors();
        const seq = await readSeqs();
        if (seq !== "" && seq !== beforeSeq) {
          sawSeq = true;
          break;
        }
        await sleep(25);
      }
      const settled = await waitQuiet(sawSeq ? 60 : 150, Math.min(options.actionTimeoutMs, 500));
      if (settled !== null) state.stateAfter = settled;
    }
    return "changed";
  };

  const inPlay = (page: Page): Promise<boolean> =>
    page
      .locator("header")
      .getByText(/^Turn \d/)
      .first()
      .isVisible()
      .catch(() => false);

  const isFinished = async (page: Page): Promise<boolean> => {
    try {
      return (await page.getByTestId("match-table").getAttribute("data-status")) === "finished";
    } catch {
      return false;
    }
  };

  const bothFinished = async (): Promise<boolean> => {
    const statuses = await Promise.all(playerSessions().map((session) => isFinished(session.page)));
    return statuses.length === 2 && statuses.every(Boolean);
  };

  const findSetupStep = async (
    session: PlayerSession,
  ): Promise<{ readonly name: string; readonly locator: Locator } | null> => {
    const page = session.page;
    const pick = page.getByTestId("battlefield-pick");
    if (await visible(pick)) {
      const target = pick.locator("[data-battlefield-index]").first();
      if ((await visible(target)) && (await enabled(target))) {
        return { name: "Pick battlefield", locator: target };
      }
    }
    const toss = page.getByTestId("turn-order-pick");
    if (await visible(toss)) {
      const second = toss.getByRole("button", { name: "Go second", exact: true });
      if ((await visible(second)) && (await enabled(second))) {
        return { name: "Go second", locator: second };
      }
      const first = toss.getByRole("button", { name: "Go first", exact: true });
      if ((await visible(first)) && (await enabled(first))) {
        return { name: "Go first", locator: first };
      }
    }
    const mulligan = page.getByTestId("mulligan");
    if (await visible(mulligan)) {
      const keep = mulligan.getByRole("button", { name: "Keep hand", exact: true });
      if ((await visible(keep)) && (await enabled(keep))) {
        return { name: "Keep hand", locator: keep };
      }
    }
    const ready = page.getByTestId("ready-to-start");
    if (await visible(ready)) {
      const start = ready.getByRole("button", { name: "Start game", exact: true });
      if ((await visible(start)) && (await enabled(start))) {
        return { name: "Start game", locator: start };
      }
    }
    return null;
  };

  const selectDeck = async (page: Page, value: string | undefined): Promise<void> => {
    if (value === undefined || value === "") return;
    const change = page.getByTestId("deck-change");
    if (!(await visible(change))) return;
    await change.click();
    const slug = value.replace(/[^a-z0-9]+/gi, "-").toLowerCase();
    const option = page.getByTestId(`deck-option-${slug}`);
    if (!(await visible(option))) {
      const cancel = page.getByTestId("deck-cancel");
      if (await visible(cancel)) await cancel.click();
      return;
    }
    await option.click();
    await page.getByTestId("deck-use").click();
  };

  const openSpectator = async (code: string): Promise<PlayerSession> => {
    const session = await openSession("spectator", "desktop");
    await session.page.goto("/online");
    await waitVisible(
      session.page.getByTestId("watch-room-code-input"),
      options.stallTimeoutMs,
      "spectator-stalled",
      "Watch room code input never appeared",
      "spectator",
    );
    await session.page.getByTestId("watch-room-code-input").fill(code);
    await session.page.getByTestId("watch-room").click();
    await waitVisible(
      session.page.getByTestId("online-watch"),
      options.stallTimeoutMs,
      "spectator-stalled",
      "Spectator page never opened the watched room",
      "spectator",
    );
    return session;
  };

  const answerPendingDecision = async (page: Page): Promise<boolean> => {
    const decision = page.getByTestId("decision");
    if (!(await visible(decision))) return false;
    for (const name of [
      "Confirm",
      "Resolve",
      "Pass",
      "Pass Focus",
      "Keep hand",
      "No",
      "Yes",
      "Continue",
      "Done",
    ]) {
      const button = decision.getByRole("button", { name, exact: true }).first();
      if ((await visible(button)) && (await button.isEnabled().catch(() => false))) {
        await clickWithProgress({ role: "p1", name, locator: button, kind: "setup" });
        return true;
      }
    }
    const candidates = await collectCandidates(page, "p1");
    const choice =
      candidates.find(
        (candidate) =>
          candidate.kind === "decision" ||
          candidate.kind === "confirm" ||
          candidate.kind === "choose",
      ) ?? candidates[0];
    if (choice === undefined) return false;
    const locator = await pickClickableLocator(page, choice.name);
    if (!(await visible(locator))) return false;
    await clickWithProgress({ role: "p1", name: choice.name, locator, kind: "setup" });
    return true;
  };

  const concede = async (session: PlayerSession): Promise<void> => {
    const page = session.page;
    throwIfErrors();
    const concedeButton = page
      .getByTestId("match-header")
      .getByRole("button", { name: "Concede", exact: true });
    // A pending decision makes the match header inert (#1031); answer it first
    // so the header control is back in the accessibility tree before conceding.
    for (let guard = 0; guard < 20; guard += 1) {
      if (await visible(concedeButton)) break;
      if (!(await answerPendingDecision(page))) break;
    }
    const toggle = page.getByTestId("match-menu-toggle");
    if (await visible(toggle)) {
      if ((await toggle.getAttribute("aria-expanded")) !== "true") {
        try {
          await toggle.click({ timeout: Math.max(500, Math.min(options.actionTimeoutMs, 5000)) });
        } catch (error) {
          const blocker = await blockerAt(toggle);
          if (blocker !== null) {
            throw new StepFailure(
              "overlay-blocked",
              `Match menu toggle was blocked by ${blocker}`,
              session.role,
            );
          }
          throw new StepFailure(
            "click-failed",
            `Could not open the match menu to concede: ${firstLine(error)}`,
            session.role,
          );
        }
        const opened = await waitUntil(
          async () => (await toggle.getAttribute("aria-expanded")) === "true",
          options.actionTimeoutMs,
        );
        if (!opened) {
          const blocker = await blockerAt(toggle);
          throw new StepFailure(
            blocker === null ? "click-failed" : "overlay-blocked",
            `Match menu did not open${blocker === null ? "" : ` (blocked by ${blocker})`}`,
            session.role,
          );
        }
      }
    }
    await waitVisible(
      concedeButton,
      options.actionTimeoutMs,
      "dead-end",
      "Concede control is not visible in the match header",
      session.role,
    );
    await clickWithProgress({
      role: session.role,
      name: "Concede",
      locator: concedeButton,
      kind: "finish",
    });
    const finish = page.getByRole("button", { name: "Concede game", exact: true });
    await waitVisible(
      finish,
      options.actionTimeoutMs,
      "dead-end",
      "Concede game confirmation never appeared",
      session.role,
    );
    await clickWithProgress({
      role: session.role,
      name: "Concede game",
      locator: finish,
      kind: "finish",
    });
    const finished = await waitUntil(() => bothFinished(), options.stallTimeoutMs);
    if (!finished) {
      throw new StepFailure(
        "no-progress",
        `Both seats never showed the finished result after Concede game (waited ${options.stallTimeoutMs}ms)`,
        session.role,
      );
    }
  };

  const captureScreenshots = async (prefix: string): Promise<string[]> => {
    const paths: string[] = [];
    for (const session of sessions) {
      const file = path.join(options.artifactDir, `${prefix}-${session.role}.png`);
      const written = await session.page
        .screenshot({ path: file, timeout: 5_000 })
        .then(() => true)
        .catch(() => false);
      if (written) paths.push(file);
    }
    return paths;
  };

  const stopSessions = async (saveTraces: boolean): Promise<void> => {
    if (sessionsClosed) return;
    sessionsClosed = true;
    for (const session of sessions) {
      session.markClosing();
      if (session.tracing) {
        if (saveTraces) {
          const file = path.join(options.artifactDir, `trace-${session.role}.zip`);
          const saved = await session.context.tracing
            .stop({ path: file })
            .then(() => true)
            .catch(() => false);
          if (saved) artifactTraces.push(file);
        } else {
          await session.context.tracing.stop().catch(() => {});
        }
      }
      await session.context.close().catch(() => {});
    }
  };

  let p1: PlayerSession | null = null;
  let p2: PlayerSession | null = null;
  let spectator: PlayerSession | null = null;

  try {
    state.phase = "lobby";
    p1 = await openSession("p1", options.p1);
    p2 = await openSession("p2", options.p2);
    log(
      `flow=${options.flow} run=${options.run} seed=${options.seed} p1=${options.p1} p2=${options.p2} spectator=${String(options.spectator)} base=${options.baseUrl} ws=${options.wsUrl}`,
    );

    if (options.flow === "quick") {
      await Promise.all([p1.page.goto("/online"), p2.page.goto("/online")]);
      await waitVisible(
        p1.page.getByTestId("quick-match"),
        options.stallTimeoutMs,
        "lobby-stalled",
        "Quick match button never appeared on p1",
        "p1",
      );
      await waitVisible(
        p2.page.getByTestId("quick-match"),
        options.stallTimeoutMs,
        "lobby-stalled",
        "Quick match button never appeared on p2",
        "p2",
      );
      await p1.page.getByTestId("quick-match").click();
      await waitVisible(
        p1.page.getByTestId("queue-status").or(p1.page.getByTestId("match-table")),
        options.stallTimeoutMs,
        "lobby-stalled",
        "Quick match did not start waiting on p1",
        "p1",
      );
      await p2.page.getByTestId("quick-match").click();
      await waitUrl(
        p1.page,
        /\/online\/room\/[A-Z2-9]{4,16}$/,
        options.stallTimeoutMs,
        "lobby-stalled",
        "Quick match did not pair p1 into a room",
      );
      await waitUrl(
        p2.page,
        /\/online\/room\/[A-Z2-9]{4,16}$/,
        options.stallTimeoutMs,
        "lobby-stalled",
        "Quick match did not pair p2 into a room",
      );
      const code = new URL(p1.page.url()).pathname.split("/").filter(Boolean).at(-1) ?? "";
      if (options.spectator) spectator = await openSpectator(code);
      await waitVisible(
        p1.page.getByTestId("match-table"),
        options.stallTimeoutMs,
        "lobby-stalled",
        "p1 never reached the match table after Quick match",
        "p1",
      );
      await waitVisible(
        p2.page.getByTestId("match-table"),
        options.stallTimeoutMs,
        "lobby-stalled",
        "p2 never reached the match table after Quick match",
        "p2",
      );
    } else {
      await p1.page.goto(`/online?seed=${options.seed}`);
      await waitVisible(
        p1.page.getByTestId("open-private"),
        options.stallTimeoutMs,
        "lobby-stalled",
        "Create room entry never appeared on p1",
        "p1",
      );
      await p1.page.getByTestId("open-private").click();
      await waitVisible(
        p1.page.getByTestId("online-create-name"),
        options.stallTimeoutMs,
        "lobby-stalled",
        "Create room form never appeared on p1",
        "p1",
      );
      await p1.page.getByTestId("online-create-name").fill("Flow P1");
      await p1.page.getByTestId("online-create").click();
      await waitUrl(
        p1.page,
        /\/online\/room\/[A-Z2-9]{4,16}$/,
        options.stallTimeoutMs,
        "lobby-stalled",
        "p1 did not open a created room",
      );
      await waitVisible(
        p1.page.getByTestId("online-lobby"),
        options.stallTimeoutMs,
        "lobby-stalled",
        "p1 lobby never appeared",
        "p1",
      );
      const code = (await p1.page.getByTestId("online-room-code").textContent())?.trim() ?? "";
      if (!/^[A-Z2-9]{4,16}$/.test(code)) {
        throw new StepFailure("lobby-stalled", `Room code was not readable: "${code}"`, "p1");
      }
      await p2.page.goto(`/online/room/${code}`);
      await waitVisible(
        p2.page.getByTestId("online-lobby"),
        options.stallTimeoutMs,
        "lobby-stalled",
        "p2 lobby never appeared after joining by code",
        "p2",
      );
      await selectDeck(p1.page, options.deckP1 ?? "starter:annie");
      await selectDeck(p2.page, options.deckP2 ?? "starter:garen");
      if (options.spectator) spectator = await openSpectator(code);
      const readyP1 = p1.page.getByTestId("online-ready");
      const readyP2 = p2.page.getByTestId("online-ready");
      await waitVisible(
        readyP1,
        options.stallTimeoutMs,
        "lobby-stalled",
        "Ready button never appeared on p1",
        "p1",
      );
      await waitVisible(
        readyP2,
        options.stallTimeoutMs,
        "lobby-stalled",
        "Ready button never appeared on p2",
        "p2",
      );
      await clickWithProgress({ role: "p1", name: "Ready", locator: readyP1, kind: "setup" });
      await clickWithProgress({ role: "p2", name: "Ready", locator: readyP2, kind: "setup" });
      await waitVisible(
        p1.page.getByTestId("match-table"),
        options.stallTimeoutMs,
        "lobby-stalled",
        "p1 never reached the match table after both ready",
        "p1",
      );
      await waitVisible(
        p2.page.getByTestId("match-table"),
        options.stallTimeoutMs,
        "lobby-stalled",
        "p2 never reached the match table after both ready",
        "p2",
      );
    }

    state.phase = "setup";
    const setupStart = Date.now();
    let lastProgress = Date.now();
    let done1 = false;
    let done2 = false;
    for (;;) {
      throwIfErrors();
      const nextDone1 = await inPlay(p1.page);
      const nextDone2 = await inPlay(p2.page);
      if (nextDone1 !== done1 || nextDone2 !== done2) lastProgress = Date.now();
      done1 = nextDone1;
      done2 = nextDone2;
      if (done1 && done2) break;
      if (Date.now() - setupStart > Math.max(options.stallTimeoutMs * 3, 60_000)) {
        throw new StepFailure("setup-stalled", "Interactive setup did not finish in time");
      }
      let acted = false;
      for (const session of [p1, p2]) {
        if (await inPlay(session.page)) continue;
        const step = await findSetupStep(session);
        if (step === null) continue;
        await clickWithProgress({
          role: session.role,
          name: step.name,
          locator: step.locator,
          kind: "setup",
        });
        acted = true;
        break;
      }
      if (acted) {
        lastProgress = Date.now();
        continue;
      }
      if (Date.now() - lastProgress > options.stallTimeoutMs) {
        throw new StepFailure(
          "setup-stalled",
          `Interactive setup had no available action for ${options.stallTimeoutMs}ms while not in play`,
        );
      }
      await sleep(80);
    }
    log(`setup finished after ${Date.now() - setupStart}ms (${state.setupSteps} setup steps)`);

    if (spectator !== null) {
      const sawBoard = await waitUntil(
        () => visible(spectator!.page.getByTestId("spectator-table")),
        options.stallTimeoutMs,
      );
      if (!sawBoard) {
        throw new StepFailure(
          "spectator-stalled",
          `Spectator never showed the live board after setup (waited ${options.stallTimeoutMs}ms)`,
          "spectator",
        );
      }
    }

    state.phase = "playing";
    const rng = createRng(options.seed + options.run * 1009);
    const mode = options.mode ?? "greedy";
    let endedBy: "finished" | "concede" = "finished";
    let noActionSince: number | null = null;
    const stalled = new Set<string>();
    let stalledSince: number | null = null;
    let stalledSignature: string | null = null;
    let stalledAction: string | null = null;
    const clearStalled = (): void => {
      stalled.clear();
      stalledSince = null;
      stalledSignature = null;
      stalledAction = null;
    };
    for (;;) {
      throwIfErrors();
      if (await bothFinished()) {
        endedBy = "finished";
        break;
      }
      if (state.actions >= options.maxActions) {
        log(`action budget ${options.maxActions} reached; conceding on p1`);
        await concede(p1);
        endedBy = "concede";
        break;
      }
      for (const session of [p1, p2]) {
        if (await closeAccidentalSetup(session.page)) {
          log(`closed the Setup dialog on ${session.role}`);
          await waitUntil(
            async () =>
              !(await visible(
                session.page.getByRole("button", { name: "Close setup", exact: true }).first(),
              )),
            1_500,
          );
        }
        const pending = session.page.getByTestId("online-pending").first();
        if (await visible(pending)) {
          const idle = await waitUntil(
            async () => !(await visible(pending)),
            options.actionTimeoutMs,
          );
          if (!idle) {
            throw new StepFailure(
              "no-progress",
              `Online action stayed pending on ${session.role} for ${options.actionTimeoutMs}ms`,
              session.role,
            );
          }
        }
      }
      if (stalled.size > 0) {
        const current = await safeSignature();
        if (current !== null && current !== stalledSignature) clearStalled();
      }
      const candidates = (
        await Promise.all([collectCandidates(p1.page, "p1"), collectCandidates(p2.page, "p2")])
      ).flat();
      if (candidates.length === 0) {
        // No celular a sheet de decisão pode começar dobrada (#579); "Show decision" é chrome,
        // então o harness só o usa para revelar o Confirm quando não há mais ação na mesa.
        let expanded = false;
        for (const session of [p1, p2]) {
          const show = session.page
            .getByRole("button", { name: "Show decision", exact: true })
            .first();
          if (!(await visible(show))) continue;
          log(`expanding the collapsed decision on ${session.role}`);
          await clickWithProgress({
            role: session.role,
            name: "Show decision",
            locator: show,
            kind: "setup",
          });
          expanded = true;
          break;
        }
        if (expanded) continue;
        if (noActionSince === null) noActionSince = Date.now();
        if (Date.now() - noActionSince > options.stallTimeoutMs) {
          throw new StepFailure(
            "dead-end",
            `No legal action appeared on either seat for ${options.stallTimeoutMs}ms while the match was not finished`,
          );
        }
        await sleep(80);
        continue;
      }
      noActionSince = null;
      const available = withoutStalled(candidates, stalled);
      if (available.length === 0) {
        if (stalledSince === null) stalledSince = Date.now();
        if (Date.now() - stalledSince > options.stallTimeoutMs) {
          throw new StepFailure(
            "no-progress",
            `${stalledAction ?? "Every action"} brought no visible progress and no other action was available within ${options.stallTimeoutMs}ms`,
            state.lastRole ?? undefined,
          );
        }
        await sleep(80);
        continue;
      }
      const choice = chooseFlowAction(available, mode, rng, state.recent);
      if (choice === null) {
        await sleep(50);
        continue;
      }
      const session = choice.role === "p1" ? p1 : p2;
      const locator = await pickClickableLocator(session.page, choice.name);
      if (!(await locator.isVisible().catch(() => false))) {
        await sleep(60);
        continue;
      }
      log(
        `choice ${choice.role} ${choice.kind} "${choice.name}" key=${flowActionKey(choice.role, choice.name)}`,
      );
      const outcome = await clickWithProgress({
        role: choice.role,
        name: choice.name,
        locator,
        kind: "game",
        key: choice.key,
        allowStall: true,
      });
      if (outcome === "stalled") {
        stalled.add(choice.key);
        stalledSince ??= Date.now();
        stalledSignature = state.stateAfter ?? (await safeSignature());
        stalledAction = `"${choice.name}" on ${choice.role}`;
        continue;
      }
      clearStalled();
    }

    if (spectator !== null) {
      const sawEnd = await waitUntil(async () => {
        const watch = spectator!.page.getByTestId("online-watch");
        if (!(await visible(watch))) return false;
        return (await watch.getAttribute("data-status")) === "finished";
      }, options.stallTimeoutMs);
      if (!sawEnd) {
        throw new StepFailure(
          "spectator-stalled",
          `Spectator did not show the finished match after both players ended (waited ${options.stallTimeoutMs}ms)`,
          "spectator",
        );
      }
    }

    throwIfErrors();
    state.phase = "done";
    log(
      `match completed endedBy=${endedBy} actions=${state.actions} setup=${state.setupSteps} duration=${Date.now() - startedAt}ms`,
    );
    const finals = await captureScreenshots("final");
    artifactFinals.push(...finals);
    await stopSessions(false);
    const latencySamplesMs = [...state.latencySamplesMs];
    return {
      flow: options.flow,
      run: options.run,
      seed: options.seed,
      roles: { p1: options.p1, p2: options.p2, spectator: options.spectator },
      status: "completed",
      endedBy,
      durationMs: Date.now() - startedAt,
      setupSteps: state.setupSteps,
      actions: state.actions,
      latencies: summarizeLatencies(latencySamplesMs),
      latencySamplesMs,
      hang: null,
      errors: [],
      artifacts: {
        dir: options.artifactDir,
        log: logPath,
        screenshots: [],
        traces: [],
        finalScreenshots: artifactFinals,
        serverLog: null,
      },
    };
  } catch (error) {
    const failure =
      error instanceof StepFailure
        ? error
        : new StepFailure(
            "internal-error",
            error instanceof Error ? (error.stack ?? error.message) : String(error),
          );
    log(
      `HANG ${failure.kind} role=${failure.role ?? state.lastRole ?? "?"} step=${state.clickCount} action=${state.lastAction ?? "-"}: ${failure.detail}`,
    );
    const sessionForState =
      sessions.find((session) => session.role === (failure.role ?? state.lastRole)) ??
      sessions.find((session) => session.role === "p1") ??
      sessions[0];
    const parts = sessionForState === undefined ? null : await readPartsSafe(sessionForState.page);
    const dialogs: string[] = [];
    for (const session of sessions) {
      for (const dialog of await visibleDialogs(session.page)) {
        const entry = `[${session.role}] ${dialog}`;
        if (!dialogs.includes(entry)) dialogs.push(entry);
      }
    }
    const stateAfter = state.stateAfter ?? (await safeSignature());
    const hang: FlowHang = {
      kind: failure.kind,
      step: state.clickCount,
      action: state.lastAction,
      role: failure.role ?? state.lastRole,
      url: sessionForState?.page.url() ?? "",
      seq: parts?.seq ?? null,
      turn: parts?.turn ?? null,
      detail: failure.detail,
      stateBefore: state.stateBefore,
      stateAfter,
      visibleDialogs: dialogs.slice(0, 10),
    };
    artifactScreenshots.push(...(await captureScreenshots("hang")));
    if (options.serverLogs !== undefined) {
      try {
        const logs = options.serverLogs();
        if (logs.trim() !== "") {
          const file = path.join(options.artifactDir, "server.log");
          fs.writeFileSync(file, logs);
          serverLog = file;
          log(`--- server logs ---\n${logs.trim()}`);
        }
      } catch {
        // best effort
      }
    }
    await stopSessions(true);
    const latencySamplesMs = [...state.latencySamplesMs];
    const errors = watchedErrors.map(formatError);
    log(
      `match failed kind=${failure.kind} step=${state.clickCount} duration=${Date.now() - startedAt}ms`,
    );
    return {
      flow: options.flow,
      run: options.run,
      seed: options.seed,
      roles: { p1: options.p1, p2: options.p2, spectator: options.spectator },
      status: "failed",
      endedBy: "hang",
      durationMs: Date.now() - startedAt,
      setupSteps: state.setupSteps,
      actions: state.actions,
      latencies: summarizeLatencies(latencySamplesMs),
      latencySamplesMs,
      hang,
      errors,
      artifacts: {
        dir: options.artifactDir,
        log: logPath,
        screenshots: artifactScreenshots,
        traces: artifactTraces,
        finalScreenshots: [],
        serverLog,
      },
    };
  } finally {
    await stopSessions(false).catch(() => {});
  }
}
