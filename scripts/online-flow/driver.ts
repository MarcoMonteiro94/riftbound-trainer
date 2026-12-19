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
import { serveCardArt } from "../play/driver";
import { classifyButton } from "../play/property";
import {
  chooseFlowAction,
  createRng,
  flowActionKey,
  stateSignature,
  summarizeLatencies,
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
  let raw: { name: string; inDecision: boolean }[];
  try {
    raw = await page.evaluate(() => {
      const found: { name: string; inDecision: boolean }[] = [];
      for (const element of document.querySelectorAll<HTMLElement>('button, [role="button"]')) {
        if (
          (element as HTMLButtonElement).disabled ||
          element.getAttribute("aria-disabled") === "true"
        ) {
          continue;
        }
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
        found.push({ name, inDecision: element.closest('[data-testid="decision"]') !== null });
      }
      return found;
    });
  } catch {
    return [];
  }
  const seen = new Set<string>();
  const out: FlowCandidate[] = [];
  for (const { name, inDecision } of raw) {
    if (/^(Cancel|Close|Minimize|List|Hide list|Show decision)$/i.test(name)) continue;
    const kind =
      classifyButton(name, inDecision) ?? (/^(Play here:|Hide here:)/.test(name) ? "move" : null);
    if (kind === null || seen.has(name)) continue;
    seen.add(name);
    out.push({ role, name, kind });
  }
  return out;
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
    });
    await context.addInitScript((wsUrl) => {
      (window as unknown as { __RIFTBOUND_ONLINE_WS_URL__?: string }).__RIFTBOUND_ONLINE_WS_URL__ =
        wsUrl;
    }, options.wsUrl);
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
          const parsed = JSON.parse(text) as {
            type?: string;
            code?: string;
            message?: string;
            seq?: number;
          };
          if (parsed.type === "error" || parsed.type === "rejected") {
            recordError(
              "ws-error",
              role,
              `ws ${parsed.type}: ${parsed.code ?? ""} ${parsed.message ?? ""} seq=${parsed.seq ?? ""}`,
            );
          }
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

  const clickWithProgress = async (input: {
    readonly role: FlowRole;
    readonly name: string;
    readonly locator: Locator;
    readonly kind: "setup" | "game" | "finish";
    readonly key?: string;
  }): Promise<void> => {
    throwIfErrors();
    const session = roleSession(input.role);
    const before = await currentSignature();
    state.clickCount += 1;
    state.lastAction = input.name;
    state.lastRole = input.role;
    state.stateBefore = before;
    state.stateAfter = null;
    log(`step ${state.clickCount} ${input.role} click "${input.name}" [${input.kind}]`);
    const preview = session.page.locator('[aria-label*="large preview" i]').first();
    if (await preview.isVisible().catch(() => false)) {
      await session.page.keyboard.press("Escape").catch(() => {});
    }
    const started = Date.now();
    try {
      await input.locator.click({
        timeout: Math.max(500, Math.min(options.actionTimeoutMs, 5000)),
      });
    } catch (error) {
      await sleep(150);
      const afterFailure = await safeSignature();
      if (afterFailure !== null && afterFailure !== before) {
        state.stateAfter = afterFailure;
        const latency = recordLatency(started);
        if (input.kind === "setup") state.setupSteps += 1;
        if (input.kind === "game") state.actions += 1;
        log(`   -> raced but changed in ${latency}ms: ${firstLine(error)}`);
        return;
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
        return;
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
      if ((await visible(target)) && (await target.isEnabled().catch(() => true))) {
        return { name: "Pick battlefield", locator: target };
      }
    }
    const toss = page.getByTestId("turn-order-pick");
    if (await visible(toss)) {
      const second = toss.getByRole("button", { name: "Go second", exact: true });
      if ((await visible(second)) && (await second.isEnabled().catch(() => false))) {
        return { name: "Go second", locator: second };
      }
      const first = toss.getByRole("button", { name: "Go first", exact: true });
      if ((await visible(first)) && (await first.isEnabled().catch(() => false))) {
        return { name: "Go first", locator: first };
      }
    }
    const mulligan = page.getByTestId("mulligan");
    if (await visible(mulligan)) {
      const keep = mulligan.getByRole("button", { name: "Keep hand", exact: true });
      if ((await visible(keep)) && (await keep.isEnabled().catch(() => false))) {
        return { name: "Keep hand", locator: keep };
      }
    }
    const ready = page.getByTestId("ready-to-start");
    if (await visible(ready)) {
      const start = ready.getByRole("button", { name: "Start game", exact: true });
      if ((await visible(start)) && (await start.isEnabled().catch(() => false))) {
        return { name: "Start game", locator: start };
      }
    }
    return null;
  };

  const selectDeck = async (page: Page, value: string | undefined): Promise<void> => {
    if (value === undefined || value === "") return;
    const select = page.getByTestId("online-deck-select");
    if (!(await visible(select))) return;
    if ((await select.locator(`option[value="${value}"]`).count()) === 0) return;
    await select.selectOption(value);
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

  const concede = async (session: PlayerSession): Promise<void> => {
    const page = session.page;
    throwIfErrors();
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
    const concedeButton = page
      .getByTestId("match-header")
      .getByRole("button", { name: "Concede", exact: true });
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
        p1.page.getByTestId("quick-match-waiting").or(p1.page.getByTestId("match-table")),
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
      const candidates = (
        await Promise.all([collectCandidates(p1.page, "p1"), collectCandidates(p2.page, "p2")])
      ).flat();
      if (candidates.length === 0) {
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
      const choice = chooseFlowAction(candidates, mode, rng, state.recent);
      if (choice === null) {
        await sleep(50);
        continue;
      }
      const session = choice.role === "p1" ? p1 : p2;
      const locator = session.page.getByRole("button", { name: choice.name, exact: true }).first();
      if (!(await locator.isVisible().catch(() => false))) {
        await sleep(60);
        continue;
      }
      log(
        `choice ${choice.role} ${choice.kind} "${choice.name}" key=${flowActionKey(choice.role, choice.name)}`,
      );
      await clickWithProgress({
        role: choice.role,
        name: choice.name,
        locator,
        kind: "game",
        key: choice.key,
      });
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
