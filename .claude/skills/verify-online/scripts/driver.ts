/**
 * Driver ad hoc da verificação online (#930): dirige o app como dois jogadores
 * reais (dois contextos de browser) e um espectador, com Postgres local e o
 * servidor online (`src/server/online/main.ts`), sem estado de jogo injetado.
 *
 * Uso:
 *   .claude/skills/verify-online/scripts/launch.sh
 *   pnpm exec tsx .claude/skills/verify-online/scripts/driver.ts --feature all
 *   pnpm exec tsx .claude/skills/verify-online/scripts/driver.ts --feature match-play,spectator-watch
 *   pnpm exec tsx .claude/skills/verify-online/scripts/driver.ts --feature hub-entry --headed
 *
 * Evidência por feature em `out/verify/evidence/<feature>/`: screenshots,
 * `report.json`, `trace-*.zip` e vídeos em `video/`.
 */

import fs from "node:fs";
import path from "node:path";
import {
  chromium,
  expect,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
  type ViewportSize,
} from "@playwright/test";

export const FEATURES = [
  "hub-entry",
  "room-lobby",
  "quick-match",
  "match-play",
  "action-timers",
  "reconnect",
  "grace-timeout",
  "concede-leave-rematch",
  "spectator-watch",
  "mobile-390x844",
] as const;

export type FeatureId = (typeof FEATURES)[number];

interface InstanceConfig {
  readonly baseUrl: string;
  readonly nextPort: number;
  readonly wsPort: number;
  readonly actionTimeoutMs: number;
  readonly disconnectGraceMs: number;
  readonly store: string;
}

interface Observation {
  readonly step: string;
  readonly values: Record<string, unknown>;
}

interface FeatureEvidence {
  readonly feature: FeatureId;
  readonly dir: string;
  readonly screenshots: string[];
  readonly traces: string[];
  readonly videos: string[];
  readonly observations: Observation[];
  readonly pageErrors: { readonly page: string; readonly message: string }[];
}

interface FeatureReport {
  readonly feature: FeatureId;
  readonly status: "passed" | "failed";
  readonly startedAt: string;
  readonly finishedAt: string;
  readonly instance: {
    readonly baseUrl: string;
    readonly wsPort: number;
    readonly actionTimeoutMs: number;
    readonly disconnectGraceMs: number;
    readonly store: string;
  };
  readonly observations: readonly Observation[];
  readonly screenshots: readonly string[];
  readonly traces: readonly string[];
  readonly videos: readonly string[];
  readonly pageErrors: readonly { readonly page: string; readonly message: string }[];
  readonly error?: string;
}

interface TrackedContext {
  readonly name: string;
  readonly context: BrowserContext;
  closed: boolean;
  traceStopped: boolean;
}

interface OpenContext {
  readonly context: BrowserContext;
  readonly page: Page;
  readonly track: TrackedContext;
  close(): Promise<void>;
}

interface ScenarioInput {
  readonly browser: Browser;
  readonly config: InstanceConfig;
  readonly ev: FeatureEvidence;
  openContext(
    name: string,
    viewport?: ViewportSize,
    options?: { readonly mobile?: boolean },
  ): Promise<OpenContext>;
}

const DESKTOP: ViewportSize = { width: 1440, height: 900 };
const MOBILE: ViewportSize = { width: 390, height: 844 };
const SEED = 7;
const EXPECT = { timeout: 15_000 };
const HIDDEN_FROM_P1 = [
  "Petty Officer",
  "Noxian Drummer",
  "Decisive Strike",
  "Recruit the Vanguard",
  "Daring Poro",
  "Crackshot Corsair",
];
const HIDDEN_FROM_P2 = ["Gust", "Sneaky Deckhand", "Tibbers", "Pouty Poro", "Mystic Poro"];

const rel = (file: string): string => path.relative(process.cwd(), file);

function loadConfig(): InstanceConfig {
  const file = path.join(process.cwd(), "out", "verify", "online", "instance.json");
  let raw: Partial<InstanceConfig> = {};
  if (fs.existsSync(file)) {
    try {
      raw = JSON.parse(fs.readFileSync(file, "utf8")) as Partial<InstanceConfig>;
    } catch {
      raw = {};
    }
  }
  const baseUrl = raw.baseUrl ?? "http://localhost:3120";
  const port = Number(new URL(baseUrl).port || "3120");
  return {
    baseUrl,
    nextPort: raw.nextPort ?? port,
    wsPort: raw.wsPort ?? 3001,
    actionTimeoutMs: raw.actionTimeoutMs ?? 300_000,
    disconnectGraceMs: raw.disconnectGraceMs ?? 30_000,
    store: raw.store ?? "postgres",
  };
}

function parseArgs(argv: readonly string[]): Record<string, string | true> {
  const out: Record<string, string | true> = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (!arg.startsWith("--")) continue;
    const next = argv[i + 1];
    if (next === undefined || next.startsWith("--")) out[arg.slice(2)] = true;
    else {
      out[arg.slice(2)] = next;
      i += 1;
    }
  }
  return out;
}

export function parseFeatureSelection(raw: string | true | undefined): FeatureId[] {
  if (raw === undefined || raw === true || raw.trim() === "" || raw === "all") return [...FEATURES];
  const names = raw
    .split(",")
    .map((name) => name.trim())
    .filter((name) => name !== "");
  const unknown = names.filter((name) => !(FEATURES as readonly string[]).includes(name));
  if (unknown.length > 0) {
    throw new Error(`Unknown feature(s): ${unknown.join(", ")}. Known: ${FEATURES.join(", ")}`);
  }
  return names as FeatureId[];
}

function createEvidence(feature: FeatureId): FeatureEvidence {
  const dir = path.join(process.cwd(), "out", "verify", "evidence", feature);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  return {
    feature,
    dir,
    screenshots: [],
    traces: [],
    videos: [],
    observations: [],
    pageErrors: [],
  };
}

function record(ev: FeatureEvidence, step: string, values: Record<string, unknown> = {}): void {
  ev.observations.push({ step, values });
}

async function shot(
  ev: FeatureEvidence,
  page: Page,
  name: string,
  fullPage = false,
): Promise<string> {
  const file = path.join(ev.dir, `${name}.png`);
  await page.screenshot({ path: file, fullPage });
  const relative = rel(file);
  ev.screenshots.push(relative);
  return relative;
}

const visible = (locator: Locator): Promise<boolean> => locator.isVisible().catch(() => false);

async function viewportMetrics(page: Page): Promise<Record<string, number>> {
  return page.evaluate(() => {
    const doc = document.documentElement;
    const body = document.body;
    const scrollWidth = Math.max(doc.scrollWidth, body?.scrollWidth ?? 0);
    const scrollHeight = Math.max(doc.scrollHeight, body?.scrollHeight ?? 0);
    return {
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      scrollWidth,
      scrollHeight,
      horizontalOverflow: Math.max(0, scrollWidth - window.innerWidth),
      verticalOverflow: Math.max(0, scrollHeight - window.innerHeight),
    };
  });
}

async function assertNoHorizontalOverflow(
  ev: FeatureEvidence,
  page: Page,
  label: string,
): Promise<Record<string, number>> {
  const metrics = await viewportMetrics(page);
  record(ev, `layout:${label}`, metrics);
  expect(metrics.horizontalOverflow, `${label} horizontal overflow`).toBeLessThanOrEqual(1);
  return metrics;
}

async function measureTargets(
  ev: FeatureEvidence,
  page: Page,
  label: string,
  testIds: readonly string[],
): Promise<void> {
  const sizes: Record<string, { width: number; height: number } | null> = {};
  for (const testId of testIds) {
    const locator = page.getByTestId(testId).first();
    if (await visible(locator)) {
      const box = await locator.boundingBox();
      sizes[testId] =
        box === null ? null : { width: Math.round(box.width), height: Math.round(box.height) };
    }
  }
  record(ev, `targets:${label}`, sizes);
}

async function openContext(
  scenario: ScenarioInput,
  ev: FeatureEvidence,
  tracks: TrackedContext[],
  name: string,
  viewport: ViewportSize,
  options: { readonly mobile?: boolean } = {},
): Promise<OpenContext> {
  const origin = new URL(scenario.config.baseUrl).origin;
  const videoDir = path.join(ev.dir, "video");
  fs.mkdirSync(videoDir, { recursive: true });
  const context = await scenario.browser.newContext({
    baseURL: scenario.config.baseUrl,
    viewport,
    hasTouch: options.mobile === true,
    isMobile: options.mobile === true,
    recordVideo: { dir: videoDir, size: viewport },
  });
  await context.addInitScript(() => {
    const clickEnter = () => {
      const enter = document.querySelector<HTMLButtonElement>('[data-testid="match-found-enter"]');
      if (enter !== null && !enter.disabled) enter.click();
    };
    window.setInterval(clickEnter, 25);
    clickEnter();
  });
  context.setDefaultTimeout(EXPECT.timeout);
  context.setDefaultNavigationTimeout(20_000);
  try {
    await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin });
  } catch {
    // clipboard permissions are optional; the UI falls back to showing the invite URL
  }
  await context.tracing.start({ screenshots: true, snapshots: true, sources: false });
  const track: TrackedContext = { name, context, closed: false, traceStopped: false };
  tracks.push(track);
  const page = await context.newPage();
  page.on("pageerror", (error) => ev.pageErrors.push({ page: name, message: error.message }));
  page.on("console", (message) => {
    if (message.type() === "error") ev.pageErrors.push({ page: name, message: message.text() });
  });
  const stopTrace = async (): Promise<void> => {
    if (track.traceStopped) return;
    track.traceStopped = true;
    const tracePath = path.join(ev.dir, `trace-${name}.zip`);
    try {
      await context.tracing.stop({ path: tracePath });
      ev.traces.push(rel(tracePath));
    } catch {
      // context may have been closed by a crash; no trace to save
    }
  };
  const close = async (): Promise<void> => {
    if (track.closed) return;
    await stopTrace();
    track.closed = true;
    await context.close().catch(() => undefined);
  };
  return { context, page, track, close };
}

/** O hub de sala com amigo (#1303); `/online` puro é a mesa do Play. */
async function openPrivate(page: Page): Promise<void> {
  await page.goto("/online?view=room");
  await page.getByTestId("open-private").click();
}

async function createRoom(
  page: Page,
  options: { readonly name?: string; readonly seed?: number } = {},
): Promise<string> {
  await openPrivate(page);
  await expect(page.getByTestId("online-lobby")).toHaveCount(0);
  if (options.name !== undefined) await page.getByTestId("online-create-name").fill(options.name);
  if (options.seed !== undefined) {
    await page.getByText("Room options", { exact: true }).click();
    await page.getByTestId("online-seed").fill(String(options.seed));
  }
  await page.getByTestId("online-create").click();
  await expect(page).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/, EXPECT);
  await expect(page.getByTestId("online-lobby")).toBeVisible(EXPECT);
  return ((await page.getByTestId("online-room-code").textContent()) ?? "").trim();
}

async function joinRoomByCode(page: Page, code: string, name?: string): Promise<void> {
  await openPrivate(page);
  if (name !== undefined) await page.getByTestId("online-join-name").fill(name);
  await page.getByTestId("online-join-code").fill(code);
  await page.getByTestId("online-join").click();
  await expect(page).toHaveURL(new RegExp(`/online/room/${code}$`), EXPECT);
  await expect(page.getByTestId("online-lobby")).toBeVisible(EXPECT);
}

async function joinRoomByLink(page: Page, code: string): Promise<void> {
  await page.goto(`/online/room/${code}`);
  await expect(page.getByTestId("online-lobby")).toBeVisible(EXPECT);
}

async function startRoom(
  scenario: ScenarioInput,
  options: { readonly seed?: number } = {},
): Promise<{
  readonly a: OpenContext;
  readonly b: OpenContext;
  readonly code: string;
  readonly pageA: Page;
  readonly pageB: Page;
}> {
  const a = await scenario.openContext("a", DESKTOP);
  const b = await scenario.openContext("b", DESKTOP);
  const roomCode = await createRoom(a.page, { name: "Ana", seed: options.seed ?? SEED });
  await joinRoomByCode(b.page, roomCode, "Bia");
  return { a, b, code: roomCode, pageA: a.page, pageB: b.page };
}

async function selectDecks(pageA: Page, pageB: Page): Promise<void> {
  await pageA.getByTestId("online-deck-select").selectOption("starter:annie");
  await pageB.getByTestId("online-deck-select").selectOption("starter:garen");
}

async function readyBoth(pageA: Page, pageB: Page): Promise<void> {
  await pageA.getByTestId("online-ready").click();
  await pageB.getByTestId("online-ready").click();
  await expect(pageA.getByTestId("match-table")).toBeVisible(EXPECT);
  await expect(pageB.getByTestId("match-table")).toBeVisible(EXPECT);
}

async function passInteractiveSetup(pageA: Page, pageB: Page): Promise<void> {
  for (let step = 0; step < 80; step += 1) {
    const inPlay = (page: Page) => visible(page.locator("header").getByText(/^Turn \d/));
    if ((await inPlay(pageA)) && (await inPlay(pageB))) return;
    for (const page of [pageA, pageB]) {
      const pick = page.getByTestId("battlefield-pick");
      if (await visible(pick)) {
        await pick.locator("[data-battlefield-index]").first().click();
      }
      const toss = page.getByTestId("turn-order-pick");
      if (await visible(toss)) {
        await toss.getByRole("button", { name: "Go second" }).click();
      }
      const mulligan = page.getByTestId("mulligan");
      if (await visible(mulligan)) {
        await mulligan.getByRole("button", { name: "Keep hand" }).click();
      }
      const ready = page.getByTestId("ready-to-start");
      if (await visible(ready)) {
        const start = ready.getByRole("button", { name: "Start game" });
        if (await visible(start)) await start.click();
      }
    }
    await pageA.waitForTimeout(120);
  }
  throw new Error("Interactive setup did not finish");
}

const handCard = (page: Page, name: string): Locator =>
  page
    .getByRole("list", { name: "Cards in your hand" })
    .getByRole("button", { name: new RegExp(`^Select ${name},`) })
    .first();

async function playCardFromHand(page: Page, name: string): Promise<void> {
  const card = handCard(page, name);
  await expect(card).toBeEnabled(EXPECT);
  await card.click();
  await page.waitForTimeout(200);
  const here = page.getByRole("button", { name: /^Play here:/ });
  for (let index = 0; index < (await here.count()); index += 1) {
    const button = here.nth(index);
    if ((await visible(button)) && (await button.isEnabled().catch(() => false))) {
      await button.click();
      await page.waitForTimeout(150);
      break;
    }
  }
  const confirm = page.getByRole("button", { name: "Confirm play" });
  if ((await visible(confirm)) && (await confirm.isEnabled().catch(() => false))) {
    await confirm.click();
    return;
  }
  const autoPay = page.getByRole("button", { name: `Auto pay for ${name}` });
  if (await visible(autoPay)) await autoPay.click();
}

async function openHeaderMenu(page: Page): Promise<void> {
  await page.getByTestId("match-header").waitFor({ state: "visible" });
  const toggle = page.getByTestId("match-menu-toggle");
  if (!(await visible(toggle))) return;
  for (let attempt = 0; attempt < 10; attempt += 1) {
    if ((await toggle.getAttribute("aria-expanded")) === "true") return;
    await toggle.click({ timeout: attempt === 0 ? 1_500 : 250 }).catch(() => undefined);
    await page.waitForTimeout(40);
  }
}

async function clickHeaderButton(page: Page, name: string, exact = true): Promise<void> {
  await openHeaderMenu(page);
  await page.getByTestId("match-header").getByRole("button", { name, exact }).click();
}

async function hiddenOpponentInDom(page: Page, forbidden: readonly string[]): Promise<void> {
  const text = await page.evaluate(() => {
    const area = document.querySelector('[data-area="opponent"]');
    return area?.textContent ?? "";
  });
  for (const name of forbidden) {
    expect(text, `opponent area shows hidden ${name}`).not.toContain(name);
  }
}

async function sessionToken(page: Page, code: string): Promise<string | null> {
  return page.evaluate((roomCode) => {
    const stored = window.localStorage.getItem(`riftbound.online.session.${roomCode}`);
    if (stored === null) return null;
    return (JSON.parse(stored) as { token?: string }).token ?? null;
  }, code);
}

async function dataSeq(page: Page): Promise<number> {
  const value = await page.getByTestId("match-table").getAttribute("data-seq");
  return Number(value);
}

// ---------------------------------------------------------------------------
// Cenários por feature
// ---------------------------------------------------------------------------

async function hubEntry(scenario: ScenarioInput): Promise<void> {
  const { ev } = scenario;
  const a = await scenario.openContext("a", DESKTOP);

  await a.page.goto("/online?seed=abc");
  await a.page.getByTestId("open-private").click();
  await expect(a.page.getByTestId("online-seed-error")).toContainText(
    "Seed must be a whole number between 0 and 4294967295.",
  );
  await expect(a.page.getByTestId("online-create")).toBeDisabled();
  await shot(ev, a.page, "01-hub-seed-error");
  record(ev, "seed validation", {
    error: await a.page.getByTestId("online-seed-error").textContent(),
    createDisabled: await a.page.getByTestId("online-create").isDisabled(),
  });

  await a.page.goto("/online?view=room");
  await expect(a.page.getByRole("heading", { name: "Play online" })).toBeVisible();
  await measureTargets(ev, a.page, "hub-desktop", ["open-private", "watch-room"]);
  await shot(ev, a.page, "02-hub");

  await a.page.getByTestId("watch-room-code-input").fill("ab");
  await a.page.getByTestId("watch-room").click();
  await expect(a.page.getByTestId("watch-entry-error")).toContainText(
    "Enter a room code (4–16 uppercase letters and digits).",
  );
  record(ev, "invalid watch code", {
    error: await a.page.getByTestId("watch-entry-error").textContent(),
  });

  await a.page.getByTestId("open-private").click();
  await measureTargets(ev, a.page, "hub-private", ["online-create", "online-join"]);
  await a.page.getByTestId("online-join-code").fill("ab");
  await a.page.getByTestId("online-join").click();
  await expect(a.page.locator("#join-error")).toContainText(
    "Enter a room code (4–16 uppercase letters and digits).",
  );
  await expect(a.page).toHaveURL(/\/online\?view=room$/);
  record(ev, "invalid join code", {
    error: await a.page.locator("#join-error").textContent(),
  });

  await a.page.getByTestId("online-create-name").fill("Ana");
  await a.page.getByText("Room options", { exact: true }).click();
  await a.page.getByTestId("online-seed").fill(String(SEED));
  await a.page.getByTestId("online-create").click();
  await expect(a.page).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/, EXPECT);
  await expect(a.page.getByTestId("online-lobby")).toBeVisible();
  const code = ((await a.page.getByTestId("online-room-code").textContent()) ?? "").trim();
  await expect(a.page.getByTestId("online-lobby-source")).toContainText(`Room ${code}`);
  await expect(a.page.getByTestId("online-lobby-source")).toContainText(`Seed ${SEED}`);
  await expect(a.page.getByTestId("online-seat-p1")).toContainText("Ana");
  await expect(a.page.getByTestId("online-lobby-status")).toContainText(
    "Waiting for an opponent to join",
  );
  const token = await sessionToken(a.page, code);
  expect(token).toBeTruthy();
  expect(a.page.url()).not.toContain(token!);
  record(ev, "create room", { code, tokenStored: token !== null, url: a.page.url() });

  await a.page.getByTestId("online-copy-invite").click();
  await expect(a.page.getByTestId("online-copy-invite")).toHaveText("Link copied");
  const clipboard = await a.page.evaluate(() => navigator.clipboard.readText()).catch(() => "");
  if (clipboard !== "") expect(clipboard).toContain(`/online/room/${code}`);
  record(ev, "copy invite link", {
    clipboard,
    button: await a.page.getByTestId("online-copy-invite").textContent(),
  });
  await shot(ev, a.page, "03-lobby-created");

  const b = await scenario.openContext("b", DESKTOP);
  await joinRoomByCode(b.page, code, "Bia");
  await expect(b.page.getByTestId("online-seat-p2")).toContainText("Bia");
  await expect(a.page.getByTestId("online-seat-p2")).toContainText("Bia");
  await expect(a.page.getByTestId("online-lobby-status")).toContainText("Your opponent is here");
  await expect(b.page.getByTestId("online-seat-p1")).toContainText("Ana");
  await shot(ev, a.page, "04-both-in-lobby");

  const c = await scenario.openContext("c", DESKTOP);
  await c.page.goto(`/online/room/${code}`);
  await expect(c.page.getByTestId("online-room-error")).toContainText("Room is full");
  await shot(ev, c.page, "05-room-full");
  record(ev, "third seat rejected", {
    error: await c.page.getByTestId("online-room-error").textContent(),
  });

  const d = await scenario.openContext("d", DESKTOP);
  await d.page.goto("/online/room/ZZZZZZZZ");
  await expect(d.page.getByTestId("online-room-error")).toContainText(
    "Room ZZZZZZZZ was not found",
  );
  record(ev, "unknown room", {
    error: await d.page.getByTestId("online-room-error").textContent(),
  });

  const e = await scenario.openContext("e", DESKTOP);
  await e.page.goto("/online/room/AB");
  await expect(e.page.getByRole("heading", { name: "Room not found" })).toBeVisible();
  await expect(e.page.getByText("That room code is not valid.")).toBeVisible();
  record(ev, "invalid room route", {
    alert: await e.page.getByText("That room code is not valid.").textContent(),
  });
}

async function roomLobby(scenario: ScenarioInput): Promise<void> {
  const { ev } = scenario;
  const started = await startRoom(scenario);
  const { pageA, pageB, code } = started;

  await expect(pageA.getByTestId("online-lobby-source")).toContainText(
    `Room ${code} · Seed ${SEED}`,
  );
  await expect(pageA.getByTestId("watch-link-lobby")).toHaveAttribute(
    "href",
    `/online/watch/${code}`,
  );
  await expect(pageA.getByTestId("online-lobby-deck-label")).toContainText("Annie – Dark Child");
  await expect(pageB.getByTestId("online-lobby-deck-label")).toContainText(
    "Garen – Might of Demacia",
  );
  await expect(pageA.getByTestId("online-seat-p1")).toContainText("Ana");
  await expect(pageA.getByTestId("online-seat-p2")).toContainText("Bia");
  await expect(pageB.getByTestId("online-seat-p1")).toContainText("Ana");
  const deckOptions = await pageA
    .getByTestId("online-deck-select")
    .locator("option")
    .evaluateAll((options) => options.map((option) => option.getAttribute("value")));
  record(ev, "lobby defaults", {
    code,
    source: await pageA.getByTestId("online-lobby-source").textContent(),
    deckOptions,
    copyInviteVisible: await visible(pageA.getByTestId("online-copy-invite")),
    watchHref: await pageA.getByTestId("watch-link-lobby").getAttribute("href"),
  });
  await shot(ev, pageA, "01-lobby");

  await pageA.getByTestId("online-deck-select").selectOption("starter:garen");
  await expect(pageA.getByTestId("online-seat-p1")).toContainText("Garen – Might of Demacia");
  await expect(pageB.getByTestId("online-seat-p1")).toContainText("Garen");
  await pageA.getByTestId("online-deck-select").selectOption("starter:annie");
  await expect(pageA.getByTestId("online-seat-p1")).toContainText("Annie – Dark Child");
  await pageB.getByTestId("online-deck-select").selectOption("starter:garen");
  await expect(pageB.getByTestId("online-seat-p2")).toContainText("Garen – Might of Demacia");
  await expect(pageA.getByTestId("online-seat-p2")).toContainText("Garen");
  await expect(pageB.getByTestId("online-seat-p1")).toContainText("Annie");
  record(ev, "deck selection", {
    p1Seat: await pageA.getByTestId("online-seat-p1").textContent(),
    p2Seat: await pageA.getByTestId("online-seat-p2").textContent(),
  });

  await pageA.getByTestId("online-ready").click();
  await expect(pageA.getByTestId("online-ready")).toBeDisabled();
  await expect(pageA.getByTestId("online-unready")).toBeVisible();
  await expect(pageA.getByTestId("online-lobby-status")).toContainText(
    "Waiting for Bia to get ready",
  );
  await expect(pageB.getByTestId("online-lobby-status")).toContainText(
    "Ana is ready. Press Ready to start.",
  );
  await shot(ev, pageA, "02-awaiting-opponent");
  record(ev, "ready waiting", {
    aStatus: await pageA.getByTestId("online-lobby-status").textContent(),
    bStatus: await pageB.getByTestId("online-lobby-status").textContent(),
  });

  await pageA.getByTestId("online-unready").click();
  await expect(pageA.getByTestId("online-ready")).toBeEnabled();
  await expect(pageA.getByTestId("online-lobby-status")).toContainText(
    "Your opponent is here. Press Ready to start.",
  );
  await expect(pageB.getByTestId("online-lobby-status")).toContainText(
    "Your opponent is here. Press Ready to start.",
  );
  await shot(ev, pageA, "03-unready");

  await pageA.getByTestId("online-ready").click();
  await pageB.getByTestId("online-ready").click();
  await expect(pageA.getByTestId("match-table")).toBeVisible(EXPECT);
  await expect(pageB.getByTestId("match-table")).toBeVisible(EXPECT);
  await expect(pageA.getByTestId("battlefield-pick")).toBeVisible(EXPECT);
  await expect(pageB.getByTestId("battlefield-pick")).toBeVisible(EXPECT);
  await expect(pageA.getByTestId("match-table")).toHaveAttribute("data-seat", "p1");
  await expect(pageB.getByTestId("match-table")).toHaveAttribute("data-seat", "p2");
  await expect(pageA.getByTestId("match-source")).toContainText(`Room ${code} · Seed ${SEED}`);
  record(ev, "ready starts interactive setup", {
    aSource: await pageA.getByTestId("match-source").textContent(),
    aSeat: await pageA.getByTestId("match-table").getAttribute("data-seat"),
    bSeat: await pageB.getByTestId("match-table").getAttribute("data-seat"),
  });
  await shot(ev, pageA, "04-setup");
}

async function chooseDeck(page: Page, id: "annie" | "garen"): Promise<void> {
  await page.getByTestId("play-you").getByRole("button", { name: "Change deck" }).click();
  const dialog = page.getByRole("dialog", { name: "Choose your deck" });
  await dialog.getByTestId(`deck-tile-${id}`).click();
  await expect(dialog).toHaveCount(0);
}

async function quickMatch(scenario: ScenarioInput): Promise<void> {
  const { ev } = scenario;
  const a = await scenario.openContext("a", DESKTOP);
  const b = await scenario.openContext("b", DESKTOP);
  const c = await scenario.openContext("c", DESKTOP);

  await a.page.goto("/online");
  await a.page.getByTestId("play-go").click();
  await expect(a.page.getByTestId("queue-status")).toHaveText("Searching for a Casual opponent…");
  await expect(a.page.getByTestId("queue-cancel")).toHaveText("Cancel search");
  await shot(ev, a.page, "01-searching");
  await a.page.getByTestId("queue-cancel").click();
  await expect(a.page.getByTestId("play-go")).toBeVisible();
  await expect(a.page).toHaveURL(/\/online$/);
  record(ev, "cancel wait", { url: a.page.url() });

  await chooseDeck(a.page, "garen");
  await a.page.getByTestId("play-go").click();
  await expect(a.page.getByTestId("queue-cancel")).toHaveText("Cancel search");
  await b.page.goto("/online");
  await chooseDeck(b.page, "annie");
  await b.page.getByTestId("play-go").click();
  await expect(a.page).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/, EXPECT);
  await expect(b.page).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/, EXPECT);
  const codeA = a.page.url().split("/").at(-1)!;
  const codeB = b.page.url().split("/").at(-1)!;
  expect(codeA).toBe(codeB);
  await expect(a.page.getByTestId("match-table")).toBeVisible(EXPECT);
  await expect(b.page.getByTestId("match-table")).toBeVisible(EXPECT);
  await expect(a.page.getByTestId("battlefield-pick")).toBeVisible(EXPECT);
  await expect(b.page.getByTestId("battlefield-pick")).toBeVisible(EXPECT);
  await expect(a.page.getByTestId("battlefield-pick")).toContainText("Trifarian War Camp");
  await expect(b.page.getByTestId("battlefield-pick")).toContainText("Void Gate");
  await expect(a.page.getByTestId("match-table")).toHaveAttribute("data-seat", "p1");
  await expect(b.page.getByTestId("match-table")).toHaveAttribute("data-seat", "p2");
  await expect(a.page.getByTestId("match-source")).toContainText(`Room ${codeA}`);
  record(ev, "paired", {
    code: codeA,
    aSeat: await a.page.getByTestId("match-table").getAttribute("data-seat"),
    bSeat: await b.page.getByTestId("match-table").getAttribute("data-seat"),
    aDeck: "starter:garen",
    bDeck: "starter:annie",
    aBattlefield: await a.page.getByTestId("battlefield-pick").textContent(),
    bBattlefield: await b.page.getByTestId("battlefield-pick").textContent(),
  });
  await shot(ev, a.page, "02-paired-setup");

  await c.page.goto("/online");
  await c.page.getByTestId("play-go").click();
  await expect(c.page.getByTestId("queue-cancel")).toHaveText("Cancel search");
  await c.page.waitForTimeout(800);
  await expect(c.page).toHaveURL(/\/online$/);
  await expect(c.page.getByTestId("match-table")).toHaveCount(0);
  await c.page.getByTestId("queue-cancel").click();
  await expect(c.page.getByTestId("play-go")).toBeVisible();
  record(ev, "third player stays out", { url: c.page.url() });
}

async function matchPlay(scenario: ScenarioInput): Promise<void> {
  const { ev } = scenario;
  const started = await startRoom(scenario);
  const { pageA, pageB, code } = started;
  await selectDecks(pageA, pageB);
  await readyBoth(pageA, pageB);
  await passInteractiveSetup(pageA, pageB);

  await expect(pageA.locator("header").getByText(/^Turn 1/)).toBeVisible(EXPECT);
  await expect(pageB.locator("header").getByText(/^Turn 1/)).toBeVisible(EXPECT);
  await expect(pageA.getByTestId("match-source")).toContainText(`Room ${code} · Seed ${SEED}`);
  await hiddenOpponentInDom(pageA, HIDDEN_FROM_P1);
  await hiddenOpponentInDom(pageB, HIDDEN_FROM_P2);
  const noticeA = pageA.getByTestId("online-priority-notice");
  const noticeB = pageB.getByTestId("online-priority-notice");
  await expect(noticeA).toHaveAttribute("data-status", "turn");
  await expect(noticeA).toHaveAttribute("data-holder", "you");
  await expect(noticeA.getByTestId("online-priority-title")).toHaveText("Your Turn");
  await expect(noticeB).toHaveAttribute("data-holder", "opponent");
  await expect(noticeB.getByTestId("online-priority-title")).toHaveText("Waiting for Ana");
  record(ev, "turn 1 priority", {
    aTitle: await noticeA.getByTestId("online-priority-title").textContent(),
    bTitle: await noticeB.getByTestId("online-priority-title").textContent(),
    aHand: await pageA
      .getByRole("list", { name: "Cards in your hand" })
      .getByRole("button")
      .evaluateAll((els) => els.map((el) => el.getAttribute("aria-label"))),
  });
  await pageA.getByTestId("setup-toggle").click();
  const panelA = pageA.getByTestId("online-room-panel");
  await expect(panelA).toBeVisible(EXPECT);
  const panelRematchCount = await panelA.getByTestId("online-rematch").count();
  expect(panelRematchCount, "room panel hides Rematch while the match is active").toBe(0);
  const panelLeaveVisible = await visible(panelA.getByTestId("online-leave"));
  record(ev, "room panel hides rematch during match", {
    rematchButtons: panelRematchCount,
    leaveVisible: panelLeaveVisible,
  });
  await pageA.getByTestId("setup-toggle").click();
  await shot(ev, pageA, "01-turn-1");

  const seqBefore = await dataSeq(pageA);
  await playCardFromHand(pageA, "Traveling Merchant");
  await expect(pageB.getByRole("region", { name: "Ana's Base" })).toContainText(
    "Traveling Merchant",
  );
  await expect(pageA.getByRole("region", { name: "Your Base" })).toContainText(
    "Traveling Merchant",
  );
  await expect(pageA.getByTestId("turn-log")).toContainText("Traveling Merchant");
  await expect(pageB.getByTestId("turn-log")).toContainText("Traveling Merchant");
  await expect(pageB.getByTestId("match-table")).not.toHaveAttribute("data-seq", String(seqBefore));
  await hiddenOpponentInDom(pageA, HIDDEN_FROM_P1);
  await hiddenOpponentInDom(pageB, HIDDEN_FROM_P2);
  record(ev, "card played from hand", {
    card: "Traveling Merchant",
    seqBefore,
    seqAfter: await dataSeq(pageA),
    aBase: await pageA.getByRole("region", { name: "Your Base" }).textContent(),
    bSeesBase: await pageB.getByRole("region", { name: "Ana's Base" }).textContent(),
  });
  await shot(ev, pageB, "02-card-on-base");

  await pageA.getByRole("button", { name: /^End Turn/ }).click();
  const decisionA = pageA.getByTestId("decision");
  await expect(decisionA).toContainText("Annie - Dark Child: ready up to 2 runes", EXPECT);
  await expect(noticeB).toHaveAttribute("data-status", "decision");
  await expect(noticeB).toHaveAttribute("data-holder", "opponent");
  await expect(noticeB).toHaveAttribute("data-waiting", "true");
  await expect(noticeB.getByTestId("online-priority-title")).toHaveText("Waiting for Ana");
  await expect(noticeB.getByTestId("online-priority-detail")).toHaveText(
    "Ana has a decision to make.",
  );
  await shot(ev, pageB, "03-decision-waiting");
  record(ev, "decision waits for opponent", {
    aDecision: await decisionA.textContent(),
    bTitle: await noticeB.getByTestId("online-priority-title").textContent(),
  });

  await pageA.getByRole("button", { name: "More: Fury Rune" }).click();
  await expect(decisionA.getByTestId("objects-counter")).toHaveText("1 of up to 2 chosen");
  await decisionA.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(noticeA).toHaveAttribute("data-status", "priority");
  await expect(noticeA).toHaveAttribute("data-holder", "you");
  await expect(noticeA.getByTestId("online-priority-title")).toHaveText("You have Priority");
  await expect(pageA.getByTestId("chain-action")).toHaveText("Resolve");
  await pageA.getByTestId("chain-action").click();
  await expect(noticeB).toHaveAttribute("data-status", "priority");
  await expect(noticeB).toHaveAttribute("data-holder", "you");
  await expect(noticeB.getByTestId("online-priority-title")).toHaveText("You have Priority");
  await expect(pageB.getByTestId("chain-action")).toHaveText("Resolve");
  await pageB.getByTestId("chain-action").click();

  await expect(noticeB).toHaveAttribute("data-status", "turn");
  await expect(noticeB).toHaveAttribute("data-holder", "you");
  await expect(noticeB.getByTestId("online-priority-title")).toHaveText("Your Turn");
  await pageB.getByRole("button", { name: /^End Turn/ }).click();
  await expect(pageA.locator("header").getByText(/^Turn 2/)).toBeVisible(EXPECT);
  record(ev, "priority chain passes", {
    seq: await dataSeq(pageA),
    turn: await pageA
      .locator("header")
      .getByText(/^Turn 2/)
      .textContent(),
  });

  await pageA
    .getByRole("button", { name: /^Move Traveling Merchant/ })
    .first()
    .click();
  await pageA.getByRole("button", { name: "Move here: Void Gate" }).click();
  await expect(pageA.getByTestId("battlefield-prompt")).toBeVisible(EXPECT);
  await expect(pageA.getByTestId("battlefield-prompt-focus")).toContainText("Focus: You");
  await expect(pageB.getByTestId("battlefield-prompt-focus")).toContainText("Focus: Ana");
  await expect(noticeA).toHaveAttribute("data-status", "priority");
  await expect(noticeA).toHaveAttribute("data-showdown", "true");
  await expect(noticeA.getByTestId("online-priority-detail")).toHaveText(
    "You have Priority on the Chain in the Showdown.",
  );
  await expect(noticeB).toHaveAttribute("data-holder", "opponent");

  await playCardFromHand(pageA, "Gust");
  await expect(pageA.getByTestId("chain-state")).toHaveText("Closed · Showdown");
  await expect(noticeA).toHaveAttribute("data-status", "priority");
  await expect(noticeA).toHaveAttribute("data-holder", "you");
  await expect(noticeB).toHaveAttribute("data-status", "priority");
  await expect(noticeB).toHaveAttribute("data-holder", "opponent");
  await expect(noticeB.getByTestId("online-priority-title")).toHaveText("Waiting for Ana");
  await expect(noticeB.getByTestId("online-priority-detail")).toHaveText(
    "Ana has Priority on the Chain in the Showdown.",
  );
  await expect(noticeB.getByTestId("online-priority-hint")).toHaveText(
    "You'll get Priority if Ana passes.",
  );
  await shot(ev, pageA, "04-chain-priority-a");
  await shot(ev, pageB, "05-chain-priority-b");
  record(ev, "showdown chain priority", {
    aDetail: await noticeA.getByTestId("online-priority-detail").textContent(),
    bTitle: await noticeB.getByTestId("online-priority-title").textContent(),
    bDetail: await noticeB.getByTestId("online-priority-detail").textContent(),
    bHint: await noticeB.getByTestId("online-priority-hint").textContent(),
  });

  await expect(pageA.getByTestId("chain-action")).toHaveText("Resolve");
  await pageA.getByTestId("chain-action").click();
  await expect(noticeB).toHaveAttribute("data-holder", "you");
  await expect(noticeB.getByTestId("online-priority-title")).toHaveText("You have Priority");
  await expect(pageB.getByTestId("chain-action")).toHaveText("Resolve");
  await pageB.getByTestId("chain-action").click();
  await expect(noticeA).toHaveAttribute("data-holder", "you");
  await expect(pageA.getByTestId("chain-action")).toHaveText("Resolve");
  await pageA.getByTestId("chain-action").click();
  await expect(noticeB).toHaveAttribute("data-holder", "you");
  await expect(pageB.getByTestId("chain-action")).toHaveText("Resolve");
  await pageB.getByTestId("chain-action").click();

  await expect(pageA.getByTestId("decision")).toContainText("Discard 1 card.", EXPECT);
  await expect(
    pageA
      .getByRole("list", { name: "Cards in your hand" })
      .getByRole("button", { name: /^Choose Traveling Merchant,/ }),
  ).toBeVisible(EXPECT);
  await expect(noticeB).toHaveAttribute("data-status", "decision");
  await expect(noticeB).toHaveAttribute("data-holder", "opponent");
  await expect(noticeB.getByTestId("online-priority-title")).toHaveText("Waiting for Ana");
  await pageA.getByTestId("decision").getByRole("button", { name: "Tibbers", exact: true }).click();
  await expect(decisionA.getByTestId("objects-counter")).toHaveText("1 of 1 chosen");
  await decisionA.getByRole("button", { name: "Confirm", exact: true }).click();

  await expect(noticeA).toHaveAttribute("data-status", "focus");
  await expect(noticeA).toHaveAttribute("data-holder", "you");
  await expect(noticeA.getByTestId("online-priority-title")).toHaveText("You have Focus");
  await expect(noticeA.getByTestId("online-priority-detail")).toHaveText(
    "You have Focus in the Showdown.",
  );
  await expect(noticeB).toHaveAttribute("data-status", "focus");
  await expect(noticeB).toHaveAttribute("data-holder", "opponent");
  await expect(noticeB.getByTestId("online-priority-title")).toHaveText("Waiting for Ana");
  await expect(noticeB.getByTestId("online-priority-detail")).toHaveText(
    "Ana has Focus in the Showdown.",
  );
  await expect(noticeB.getByTestId("online-priority-hint")).toHaveText(
    "You'll get Focus if Ana passes.",
  );
  await shot(ev, pageA, "06-showdown-focus-a");
  record(ev, "showdown focus", {
    aTitle: await noticeA.getByTestId("online-priority-title").textContent(),
    bDetail: await noticeB.getByTestId("online-priority-detail").textContent(),
  });

  await pageA.getByRole("button", { name: "Pass Focus" }).click();
  await expect(noticeB).toHaveAttribute("data-status", "focus");
  await expect(noticeB).toHaveAttribute("data-holder", "you");
  await expect(noticeB.getByTestId("online-priority-title")).toHaveText("You have Focus");
  await expect(noticeA).toHaveAttribute("data-holder", "opponent");
  await expect(noticeA.getByTestId("online-priority-title")).toHaveText("Waiting for Bia");
  await expect(noticeA.getByTestId("online-priority-detail")).toHaveText(
    "Bia has Focus in the Showdown.",
  );
  await shot(ev, pageB, "07-showdown-focus-b");
  await pageB.getByRole("button", { name: "Pass Focus" }).click();
  await expect(pageA.getByTestId("battlefield-prompt")).toHaveCount(0);
  await expect(noticeA).toHaveAttribute("data-status", "turn");
  await expect(noticeA.getByTestId("online-priority-title")).toHaveText("Your Turn");
  await hiddenOpponentInDom(pageA, HIDDEN_FROM_P1);
  await hiddenOpponentInDom(pageB, HIDDEN_FROM_P2);
  record(ev, "showdown closed", {
    aTitle: await noticeA.getByTestId("online-priority-title").textContent(),
    seq: await dataSeq(pageA),
  });
}

async function actionTimers(scenario: ScenarioInput): Promise<void> {
  const { ev, config } = scenario;
  const started = await startRoom(scenario);
  const { pageA, pageB } = started;
  await selectDecks(pageA, pageB);
  await readyBoth(pageA, pageB);
  await expect(pageA.getByTestId("battlefield-pick")).toBeVisible(EXPECT);
  await expect(pageB.getByTestId("battlefield-pick")).toBeVisible(EXPECT);
  await expect(pageB.getByTestId("player-clock").first()).toHaveText(/^\d+:\d{2}$/);
  const seqBefore = await dataSeq(pageB);
  const logBefore =
    (await pageB
      .getByTestId("turn-log")
      .textContent()
      .catch(() => "")) ?? "";
  const clockBefore = await pageB.getByTestId("player-clock").first().textContent();
  await shot(ev, pageB, "01-before-timeout");
  const waitMs = config.actionTimeoutMs * 4 + 15_000;
  await expect
    .poll(async () => dataSeq(pageB), { timeout: waitMs, intervals: [150, 250, 400] })
    .toBeGreaterThan(seqBefore);
  await expect
    .poll(
      async () =>
        (await pageB
          .getByTestId("turn-log")
          .textContent()
          .catch(() => "")) ?? "",
      { timeout: waitMs, intervals: [150, 250, 400] },
    )
    .not.toBe(logBefore);
  await expect
    .poll(async () => dataSeq(pageA), { timeout: waitMs, intervals: [150, 250, 400] })
    .toBeGreaterThan(seqBefore);
  const logAfter =
    (await pageB
      .getByTestId("turn-log")
      .textContent()
      .catch(() => "")) ?? "";
  record(ev, "action timeout advanced", {
    configuredActionTimeoutMs: config.actionTimeoutMs,
    seqBefore,
    seqAfter: await dataSeq(pageB),
    clockBefore,
    logBefore: logBefore.slice(0, 200),
    logAfter: logAfter.slice(0, 200),
  });
  await shot(ev, pageB, "02-after-timeout");
}

async function reconnect(scenario: ScenarioInput): Promise<void> {
  const { ev, config } = scenario;
  const started = await startRoom(scenario);
  const { pageA, pageB, code } = started;
  const b = started.b;
  await selectDecks(pageA, pageB);
  await readyBoth(pageA, pageB);
  await expect(pageA.getByTestId("battlefield-pick")).toBeVisible(EXPECT);
  await pageA.getByTestId("battlefield-pick").locator("[data-battlefield-index]").first().click();
  await expect(pageA.getByTestId("match-table")).toHaveAttribute("data-seq", "1");
  await expect(pageB.getByTestId("match-table")).toHaveAttribute("data-seq", "1");

  const sessionKey = `riftbound.online.session.${code}`;
  const storedB = await pageB.evaluate((key) => window.sessionStorage.getItem(key), sessionKey);
  expect(storedB).not.toBeNull();
  const tokenB = (JSON.parse(storedB!) as { token: string }).token;
  await pageB.close();
  const banner = pageA.getByTestId("presence-notice");
  await expect(banner).toBeVisible(EXPECT);
  await expect(banner).toContainText(/disconnected/i);
  await expect(banner).toContainText(/waiting/i);
  await expect(pageA.getByTestId("game-result")).toHaveCount(0);
  await shot(ev, pageA, "01-presence-banner");
  record(ev, "opponent disconnected", {
    configuredGraceMs: config.disconnectGraceMs,
    banner: await banner.textContent(),
    seq: await dataSeq(pageA),
  });

  const pageB2 = await b.context.newPage();
  await pageB2.addInitScript(
    ({ key, value }) => {
      window.sessionStorage.setItem(key, value);
    },
    { key: sessionKey, value: storedB! },
  );
  await pageB2.goto(`/online/room/${code}`);
  await expect(pageB2.getByTestId("match-table")).toBeVisible(EXPECT);
  await expect(pageB2.getByTestId("match-table")).toHaveAttribute("data-seat", "p2");
  await expect(pageB2.getByTestId("match-table")).toHaveAttribute("data-seq", "1");
  await expect(pageB2.getByTestId("battlefield-pick")).toBeVisible(EXPECT);
  const resumedToken = await sessionToken(pageB2, code);
  expect(resumedToken).toBe(tokenB);
  await expect(pageA.getByTestId("presence-notice")).toHaveCount(0);
  await shot(ev, pageB2, "02-resumed-table");

  await pageB2.getByTestId("battlefield-pick").locator("[data-battlefield-index]").first().click();
  await expect(pageA.getByTestId("match-table")).toHaveAttribute("data-seq", "2");
  await expect(pageB2.getByTestId("match-table")).toHaveAttribute("data-seq", "2");
  record(ev, "resumed seat continues", {
    tokenSame: resumedToken === tokenB,
    bannerGone: (await pageA.getByTestId("presence-notice").count()) === 0,
    seqAfterResumePick: await dataSeq(pageA),
  });
}

async function graceTimeout(scenario: ScenarioInput): Promise<void> {
  const { ev, config } = scenario;
  const started = await startRoom(scenario);
  const { pageA, pageB } = started;
  await selectDecks(pageA, pageB);
  await readyBoth(pageA, pageB);
  await expect(pageA.getByTestId("battlefield-pick")).toBeVisible(EXPECT);
  await pageB.close();
  const banner = pageA.getByTestId("presence-notice");
  await expect(banner).toBeVisible(EXPECT);
  const bannerText = (await banner.textContent()) ?? "";
  await shot(ev, pageA, "01-grace-banner");
  const result = pageA.getByTestId("game-result");
  await expect(result).toBeVisible({ timeout: config.disconnectGraceMs + 15_000 });
  await expect(result).toContainText("You win");
  await expect(result).toContainText("Your opponent conceded.");
  await expect(result).toHaveAttribute("data-outcome", "win");
  await shot(ev, pageA, "02-grace-result");
  record(ev, "grace expired concedes absent seat", {
    configuredGraceMs: config.disconnectGraceMs,
    banner: bannerText,
    result: await result.textContent(),
    seq: await dataSeq(pageA),
  });
}

async function concedeLeaveRematch(scenario: ScenarioInput): Promise<void> {
  const { ev } = scenario;
  const started = await startRoom(scenario);
  const { pageA, pageB, code } = started;
  await readyBoth(pageA, pageB);
  await expect(pageA.getByTestId("battlefield-pick")).toBeVisible(EXPECT);
  await expect(pageB.getByTestId("battlefield-pick")).toBeVisible(EXPECT);

  await clickHeaderButton(pageA, "Concede");
  await pageA.getByRole("button", { name: "Concede game" }).click();
  const resultA = pageA.getByTestId("game-result");
  const resultB = pageB.getByTestId("game-result");
  await expect(resultA).toBeVisible(EXPECT);
  await expect(resultB).toBeVisible(EXPECT);
  await expect(resultA).toContainText("You conceded.");
  await expect(resultA).toHaveAttribute("data-outcome", "loss");
  await expect(resultB).toContainText("Your opponent conceded.");
  await expect(resultB).toHaveAttribute("data-outcome", "win");
  await expect(pageA.getByTestId("match-table")).toHaveAttribute("data-seq", "1");
  await expect(pageB.getByTestId("match-table")).toHaveAttribute("data-seq", "1");
  await expect(pageA.getByTestId("turn-log")).toContainText(/conceded/i);
  await expect(pageB.getByTestId("turn-log")).toContainText(/conceded/i);
  await shot(ev, pageA, "01-concede-result-a");
  await shot(ev, pageB, "02-concede-result-b");
  record(ev, "concede", {
    aResult: await resultA.textContent(),
    bResult: await resultB.textContent(),
    aLog: await pageA.getByTestId("turn-log").textContent(),
    bLog: await pageB.getByTestId("turn-log").textContent(),
  });

  const rematchA = resultA.getByTestId("online-rematch");
  await expect(rematchA).toBeEnabled();
  await expect(rematchA).toHaveText("Rematch");
  await rematchA.click();
  await expect(rematchA).toBeDisabled();
  await expect(rematchA).toHaveText("Waiting for Opponent…");
  await expect(resultB.getByTestId("online-rematch-hint")).toHaveText("Opponent wants a rematch.");
  const rematchB = resultB.getByTestId("online-rematch");
  await expect(rematchB).toBeEnabled();
  await pageA.waitForTimeout(400);
  await expect(resultA).toBeVisible();
  await expect(resultB).toBeVisible();
  await expect(pageA.getByTestId("battlefield-pick")).toHaveCount(0);
  await shot(ev, pageA, "03-rematch-waiting");
  await shot(ev, pageB, "04-rematch-hint");
  record(ev, "rematch one vote waits", {
    aButton: await rematchA.textContent(),
    bHint: await resultB.getByTestId("online-rematch-hint").textContent(),
    seq: await dataSeq(pageA),
  });

  await rematchB.click();
  await expect(pageA.getByTestId("battlefield-pick")).toBeVisible(EXPECT);
  await expect(pageB.getByTestId("battlefield-pick")).toBeVisible(EXPECT);
  await expect(pageA.getByTestId("game-result")).toHaveCount(0);
  await expect(pageB.getByTestId("game-result")).toHaveCount(0);
  await expect(pageA.getByTestId("match-table")).toHaveAttribute("data-seq", "0");
  await expect(pageB.getByTestId("match-table")).toHaveAttribute("data-seq", "0");
  const sourceA = (await pageA.getByTestId("match-source").textContent()) ?? "";
  const sourceB = (await pageB.getByTestId("match-source").textContent()) ?? "";
  const seedA = Number(/Seed (\d+)/.exec(sourceA)?.[1]);
  const seedB = Number(/Seed (\d+)/.exec(sourceB)?.[1]);
  expect(seedA).toBe(seedB);
  expect(seedA).not.toBe(SEED);
  const tokenA = await sessionToken(pageA, code);
  const tokenB = await sessionToken(pageB, code);
  expect(tokenA).toBeTruthy();
  expect(tokenB).toBeTruthy();
  expect(tokenA).not.toBe(tokenB);
  await shot(ev, pageA, "05-rematch-new-setup-a");
  await shot(ev, pageB, "06-rematch-new-setup-b");
  record(ev, "rematch starts new match", {
    sourceA,
    sourceB,
    newSeed: seedA,
    aSeat: await pageA.getByTestId("match-table").getAttribute("data-seat"),
    bSeat: await pageB.getByTestId("match-table").getAttribute("data-seat"),
    tokensSame: true,
  });

  await clickHeaderButton(pageA, "Concede");
  await pageA.getByRole("button", { name: "Concede game" }).click();
  const secondResult = pageA.getByTestId("game-result");
  await expect(secondResult).toBeVisible(EXPECT);
  await expect(secondResult).toContainText("You conceded.");
  await expect(pageB.getByTestId("game-result")).toBeVisible(EXPECT);
  await pageA.getByTestId("game-result").getByTestId("online-leave").click();
  await expect(pageA).toHaveURL(/\/online$/, EXPECT);
  expect(pageA.url()).not.toContain(tokenA!);
  expect(pageA.url()).not.toContain(code);
  expect(await sessionToken(pageA, code)).toBeNull();
  await expect(pageA.getByText(tokenA!)).toHaveCount(0);
  await expect(pageB.getByTestId("game-result")).toContainText("Your opponent conceded.");
  await shot(ev, pageA, "07-left-to-hub");
  record(ev, "leave room from result", {
    url: pageA.url(),
    tokenCleared: (await sessionToken(pageA, code)) === null,
    opponentStillResult: await pageB.getByTestId("game-result").textContent(),
  });
}

async function spectatorWatch(scenario: ScenarioInput): Promise<void> {
  const { ev } = scenario;
  const started = await startRoom(scenario);
  const { pageA, pageB, code } = started;
  const c = await scenario.openContext("c", DESKTOP);

  await expect(pageA.getByTestId("watch-link-lobby")).toHaveAttribute(
    "href",
    `/online/watch/${code}`,
  );
  await c.page.goto("/online?view=room");
  await c.page.getByTestId("watch-room-code-input").fill(code);
  await c.page.getByTestId("watch-room").click();
  await expect(c.page).toHaveURL(new RegExp(`/online/watch/${code}$`), EXPECT);
  await expect(c.page.getByTestId("online-watch-lobby")).toBeVisible(EXPECT);
  await expect(c.page.getByTestId("watch-lobby-status")).toHaveText("Match not started yet");
  await expect(c.page.getByTestId("spectator-table")).toHaveCount(0);
  await shot(ev, c.page, "01-watch-lobby");

  await readyBoth(pageA, pageB);
  await expect(c.page.getByTestId("spectator-table")).toBeVisible(EXPECT);
  await expect(c.page.getByTestId("online-watch-lobby")).toHaveCount(0);
  await expect(c.page.getByTestId("online-watch")).toHaveAttribute("data-seq", "0");
  await passInteractiveSetup(pageA, pageB);
  const seqInPlay = await dataSeq(pageA);
  await expect
    .poll(
      async () => Number(await c.page.getByTestId("online-watch").getAttribute("data-seq")),
      EXPECT,
    )
    .toBe(seqInPlay);

  const watch = c.page.getByTestId("online-watch");
  const watchText = (await watch.textContent()) ?? "";
  expect(watchText).toContain("Player 1");
  expect(watchText).toContain("Player 2");
  expect(watchText).not.toMatch(/\bYou\b/);
  expect(watchText).not.toMatch(/\bYour\b/);
  for (const testId of [
    "play-action",
    "setup-toggle",
    "undo-redo",
    "online-rematch",
    "match-header",
    "game-result",
  ]) {
    await expect(c.page.getByTestId(testId)).toHaveCount(0);
  }
  const handAreaCount = await c.page.locator('[data-area="hand"]').count();
  const opponentHandAreaCount = await c.page.locator('[data-area="opponent-hand"]').count();
  await shot(ev, c.page, "02-spectator-live");
  const metrics = await viewportMetrics(c.page);
  record(ev, "spectator live board", {
    seq: await c.page.getByTestId("online-watch").getAttribute("data-seq"),
    watchTextSample: watchText.slice(0, 240),
    viewport: metrics,
    handAreaCount,
    opponentHandAreaCount,
    handsOpenRequirement: "#957",
  });

  const seqBeforePlay = Number(await watch.getAttribute("data-seq"));
  await playCardFromHand(pageA, "Traveling Merchant");
  await expect
    .poll(async () => Number(await watch.getAttribute("data-seq")), EXPECT)
    .toBeGreaterThan(seqBeforePlay);
  const seqAfterPlay = Number(await watch.getAttribute("data-seq"));
  await expect(
    c.page
      .getByTestId("spectator-player-p1")
      .getByRole("img", { name: new RegExp("Traveling Merchant") }),
  ).toBeVisible(EXPECT);
  await expect(c.page.getByTestId("turn-log")).toContainText("Traveling Merchant");
  const logText = (await c.page.getByTestId("turn-log").textContent()) ?? "";
  expect(logText).toContain("Player 1");
  expect(logText).not.toMatch(/\bYou\b/);
  await shot(ev, c.page, "03-spectator-card-played");
  record(ev, "spectator sees card live", {
    seqBeforePlay,
    seqAfterPlay,
    logContainsPlayer1: logText.includes("Player 1"),
  });

  const card = c.page.getByTestId("spectator-player-p1").getByRole("img").first();
  await card.click({ force: true }).catch(() => undefined);
  await c.page.keyboard.press("Escape");
  await c.page.getByTestId("spectator-table").click({ position: { x: 5, y: 5 } });
  await c.page.waitForTimeout(400);
  await expect(watch).toHaveAttribute("data-seq", String(seqAfterPlay));
  record(ev, "spectator cannot act", { seq: await watch.getAttribute("data-seq") });

  await c.close();
  await expect(pageA.getByTestId("match-table")).toHaveAttribute("data-seq", String(seqAfterPlay));
  await expect(pageB.getByTestId("match-table")).toHaveAttribute("data-seq", String(seqAfterPlay));
  await expect(pageA.getByTestId("game-result")).toHaveCount(0);
  record(ev, "closing spectator leaves match intact", {
    seqA: await dataSeq(pageA),
    seqB: await dataSeq(pageB),
  });
}

async function mobileFlow(scenario: ScenarioInput): Promise<void> {
  const { ev } = scenario;
  const a = await scenario.openContext("a", MOBILE, { mobile: true });
  const b = await scenario.openContext("b", MOBILE, { mobile: true });

  await a.page.goto("/online?view=room");
  await expect(a.page.getByRole("heading", { name: "Play online" })).toBeVisible();
  await assertNoHorizontalOverflow(ev, a.page, "hub");
  await measureTargets(ev, a.page, "hub", ["open-private", "watch-room"]);
  await shot(ev, a.page, "01-hub-mobile");

  const code = await createRoom(a.page, { name: "Ana", seed: SEED });
  await assertNoHorizontalOverflow(ev, a.page, "lobby");
  await measureTargets(ev, a.page, "lobby", ["online-ready", "online-deck-select", "online-leave"]);
  await shot(ev, a.page, "02-lobby-mobile");

  await joinRoomByLink(b.page, code);
  await assertNoHorizontalOverflow(ev, b.page, "lobby-joined");
  await expect(a.page.getByTestId("online-seat-p2")).toContainText("Player 2");
  await expect(a.page.getByTestId("online-lobby")).toBeVisible();
  // Set decks through the real selects (mobile layout keeps the native select).
  await a.page.getByTestId("online-deck-select").selectOption("starter:annie");
  await b.page.getByTestId("online-deck-select").selectOption("starter:garen");
  await a.page.getByTestId("online-ready").click();
  await b.page.getByTestId("online-ready").click();
  await expect(a.page.getByTestId("match-table")).toBeVisible(EXPECT);
  await expect(b.page.getByTestId("match-table")).toBeVisible(EXPECT);
  await expect(a.page.getByTestId("battlefield-pick")).toBeVisible(EXPECT);

  const boardMetrics = await viewportMetrics(a.page);
  record(ev, "layout:setup-mobile", boardMetrics);
  expect(boardMetrics.horizontalOverflow, "setup mobile horizontal overflow").toBeLessThanOrEqual(
    1,
  );
  await shot(ev, a.page, "03-setup-mobile");
  await passInteractiveSetup(a.page, b.page);
  await expect(a.page.locator("header").getByText(/^Turn 1/)).toBeVisible(EXPECT);
  await expect(b.page.locator("header").getByText(/^Turn 1/)).toBeVisible(EXPECT);

  const tableMetrics = await assertNoHorizontalOverflow(ev, a.page, "table-mobile");
  await shot(ev, a.page, "04-table-mobile");
  await shot(ev, b.page, "05-table-mobile-opponent");
  expect(tableMetrics.verticalOverflow, "table mobile vertical overflow").toBeLessThanOrEqual(1);

  await playCardFromHand(a.page, "Traveling Merchant");
  await expect(b.page.getByRole("region", { name: "Ana's Base" })).toContainText(
    "Traveling Merchant",
    EXPECT,
  );
  await expect(a.page.getByTestId("turn-log")).toContainText("Traveling Merchant");
  await shot(ev, a.page, "06-card-played-mobile");
  await shot(ev, b.page, "07-opponent-sees-card-mobile");
  record(ev, "mobile hand play", {
    card: "Traveling Merchant",
    bBase: await b.page.getByRole("region", { name: "Ana's Base" }).textContent(),
  });

  await clickHeaderButton(a.page, "Concede");
  await a.page.getByRole("button", { name: "Concede game" }).click();
  const resultA = a.page.getByTestId("game-result");
  await expect(resultA).toBeVisible(EXPECT);
  await expect(resultA).toContainText("You conceded.");
  await expect(b.page.getByTestId("game-result")).toContainText("Your opponent conceded.");
  await assertNoHorizontalOverflow(ev, a.page, "result-mobile");
  await shot(ev, a.page, "08-result-mobile");
  await measureTargets(ev, a.page, "result", ["online-rematch", "online-leave"]);
  record(ev, "layout:result-mobile", await viewportMetrics(a.page));
}

const SCENARIOS: Record<FeatureId, (scenario: ScenarioInput) => Promise<void>> = {
  "hub-entry": hubEntry,
  "room-lobby": roomLobby,
  "quick-match": quickMatch,
  "match-play": matchPlay,
  "action-timers": actionTimers,
  reconnect,
  "grace-timeout": graceTimeout,
  "concede-leave-rematch": concedeLeaveRematch,
  "spectator-watch": spectatorWatch,
  "mobile-390x844": mobileFlow,
};

async function runFeature(
  browser: Browser,
  config: InstanceConfig,
  feature: FeatureId,
): Promise<FeatureReport> {
  const ev = createEvidence(feature);
  const tracks: TrackedContext[] = [];
  const startedAt = new Date().toISOString();
  let error: string | undefined;
  const scenario: ScenarioInput = {
    browser,
    config,
    ev,
    openContext: (name, viewport = DESKTOP, options = {}) =>
      openContext(scenario, ev, tracks, name, viewport, options),
  };
  try {
    await SCENARIOS[feature](scenario);
  } catch (caught) {
    error = caught instanceof Error ? (caught.stack ?? caught.message) : String(caught);
    const pages = tracks.flatMap((track) => track.context.pages());
    const last = pages.at(-1);
    if (last !== undefined && !last.isClosed()) {
      await shot(ev, last, "failure").catch(() => undefined);
    }
  } finally {
    for (const track of tracks) {
      if (track.closed) continue;
      if (!track.traceStopped) {
        track.traceStopped = true;
        const tracePath = path.join(ev.dir, `trace-${track.name}.zip`);
        try {
          await track.context.tracing.stop({ path: tracePath });
          ev.traces.push(rel(tracePath));
        } catch {
          // ignore trace failures on failed contexts
        }
      }
      track.closed = true;
      await track.context.close().catch(() => undefined);
    }
    const videoDir = path.join(ev.dir, "video");
    if (fs.existsSync(videoDir)) {
      for (const file of fs.readdirSync(videoDir)) {
        if (file.endsWith(".webm")) ev.videos.push(rel(path.join(videoDir, file)));
      }
    }
  }
  const report: FeatureReport = {
    feature,
    status: error === undefined ? "passed" : "failed",
    startedAt,
    finishedAt: new Date().toISOString(),
    instance: {
      baseUrl: config.baseUrl,
      wsPort: config.wsPort,
      actionTimeoutMs: config.actionTimeoutMs,
      disconnectGraceMs: config.disconnectGraceMs,
      store: config.store,
    },
    observations: ev.observations,
    screenshots: ev.screenshots,
    traces: ev.traces,
    videos: ev.videos,
    pageErrors: ev.pageErrors,
    ...(error === undefined ? {} : { error }),
  };
  fs.writeFileSync(path.join(ev.dir, "report.json"), JSON.stringify(report, null, 2));
  return report;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (args.list === true) {
    console.log(FEATURES.join("\n"));
    return;
  }
  const loaded = loadConfig();
  const baseUrl = typeof args["base-url"] === "string" ? args["base-url"] : loaded.baseUrl;
  const config: InstanceConfig = { ...loaded, baseUrl };
  const selected = parseFeatureSelection(args.feature);
  const headed = args.headed === true;
  const browser = await chromium.launch({ headless: !headed });
  const reports: FeatureReport[] = [];
  let failed = 0;
  try {
    for (const feature of selected) {
      const started = Date.now();
      const report = await runFeature(browser, config, feature);
      reports.push(report);
      const elapsed = ((Date.now() - started) / 1000).toFixed(1);
      console.log(
        `${report.status === "passed" ? "ok  " : "FAIL"} ${feature} (${elapsed}s) → out/verify/evidence/${feature}/report.json`,
      );
      if (report.status === "failed") {
        failed += 1;
        if (report.error !== undefined)
          console.error(report.error.split("\n").slice(0, 6).join("\n"));
      }
      if (report.pageErrors.length > 0) {
        console.log(`     page errors: ${report.pageErrors.length} (see report.json)`);
      }
    }
  } finally {
    await browser.close().catch(() => undefined);
  }
  const sessionPath = path.join(process.cwd(), "out", "verify", "evidence", "session.json");
  const fresh = args["fresh-session"] === true;
  const previous = new Map<FeatureId, FeatureReport>();
  if (!fresh && fs.existsSync(sessionPath)) {
    try {
      const existing = JSON.parse(fs.readFileSync(sessionPath, "utf8")) as {
        reports?: FeatureReport[];
      };
      for (const report of existing.reports ?? []) previous.set(report.feature, report);
    } catch {
      // ignore a corrupt previous session; this run rewrites it
    }
  }
  for (const report of reports) previous.set(report.feature, report);
  const merged = FEATURES.map((feature) => previous.get(feature)).filter(
    (report): report is FeatureReport => report !== undefined,
  );
  const session = {
    baseUrl,
    wsPort: config.wsPort,
    actionTimeoutMs: config.actionTimeoutMs,
    disconnectGraceMs: config.disconnectGraceMs,
    store: config.store,
    finishedAt: new Date().toISOString(),
    reports: merged,
  };
  fs.mkdirSync(path.dirname(sessionPath), { recursive: true });
  fs.writeFileSync(sessionPath, JSON.stringify(session, null, 2));
  console.log(`session: ${rel(sessionPath)}`);
  process.exit(failed === 0 ? 0 : 1);
}

if (process.argv[1] !== undefined && /driver\.ts$/.test(process.argv[1])) {
  void main();
}
