/**
 * E2E do #978: em partida longa o `welcome` do espectador passa de 64 KiB.
 * Dois contextos jogam Annie × Garen (seed 7) pela UI real até o snapshot
 * passar do limite antigo; um terceiro contexto abre `/online/watch/<code>`
 * no meio da partida, recebe o `welcome` grande e mostra o board (não o
 * Lobby), acompanhando os `state` seguintes; o reload de um jogador também
 * aceita o `welcome/resume` grande.
 */

import { WebSocket as NodeWebSocket } from "ws";
import { expect, test, type BrowserContext, type Locator, type Page } from "@playwright/test";
import {
  chooseFlowAction,
  createRng,
  flowCandidates,
  withoutStalled,
  type FlowButton,
  type FlowCandidate,
} from "../../../scripts/online-flow/core";
import {
  newAuthedContext,
  e2eAccountToken,
  E2E_WS_AUTH_SECRET,
  startOnlineFixture,
  type OnlineFixture,
  openPrivateRoom,
  selectLobbyDeck,
} from "./fixture";

const SEED = 7;
/** The old limit was 64 KiB (65_536); cross it with room for both snapshots. */
const TARGET_WELCOME_BYTES = 70_000;
const OLD_LIMIT_BYTES = 64 * 1024;
const PLAY_TIMEOUT_MS = 240_000;

interface FrameRecorder {
  readonly frames: string[];
}

function recordFrames(page: Page): FrameRecorder {
  const recorder: FrameRecorder = { frames: [] };
  page.on("websocket", (socket) => {
    socket.on("framereceived", (frame) => {
      const payload = frame.payload;
      recorder.frames.push(typeof payload === "string" ? payload : String(payload));
    });
  });
  return recorder;
}

function welcomeFrames(frames: readonly string[]): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  for (const frame of frames) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(frame);
    } catch {
      continue;
    }
    if (typeof parsed !== "object" || parsed === null) continue;
    const record = parsed as Record<string, unknown>;
    if (record.type === "welcome") out.push(record);
  }
  return out;
}

const visible = (locator: Locator) => locator.isVisible().catch(() => false);

/** Plays the whole interactive setup over the real table, both humans. */
async function passInteractiveSetup(pageA: Page, pageB: Page): Promise<void> {
  for (let step = 0; step < 60; step += 1) {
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

async function readButtons(page: Page): Promise<FlowButton[]> {
  return page.evaluate(() => {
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
      const name = String(element.getAttribute("aria-label") ?? element.textContent ?? "")
        .trim()
        .replace(/\s+/g, " ");
      if (name === "") continue;
      const decision = element.closest('[data-testid="decision"]');
      const head = decision?.firstElementChild ?? null;
      const dialog = element.closest('[role="dialog"]');
      const disabled =
        (element as HTMLButtonElement).disabled || element.getAttribute("aria-disabled") === "true";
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
}

async function collectCandidates(page: Page, role: "p1" | "p2"): Promise<FlowCandidate[]> {
  return flowCandidates(await readButtons(page), role);
}

async function quickSignature(page: Page): Promise<string> {
  return page.evaluate(() => {
    const table = document.querySelector<HTMLElement>('[data-testid="match-table"]');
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
        .trim()
        .replace(/\s+/g, " ");
      if (name === "") continue;
      const disabled =
        (element as HTMLButtonElement).disabled || element.getAttribute("aria-disabled") === "true";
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
    return [table?.dataset.seq ?? "", decision, buttons.join("\u0001")].join("\u0002");
  });
}

async function clickCandidate(page: Page, name: string): Promise<boolean> {
  return page.evaluate((wanted) => {
    for (const element of document.querySelectorAll<HTMLElement>('button, [role="button"]')) {
      if (
        typeof element.checkVisibility === "function" &&
        !element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
      ) {
        continue;
      }
      const rect = element.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) continue;
      const label = String(element.getAttribute("aria-label") ?? element.textContent ?? "")
        .trim()
        .replace(/\s+/g, " ");
      if (label !== wanted) continue;
      if (
        (element as HTMLButtonElement).disabled ||
        element.getAttribute("aria-disabled") === "true"
      ) {
        continue;
      }
      element.click();
      return true;
    }
    return false;
  }, name);
}

/** One real UI action on whichever seat has a legal button, waiting for visible progress. */
async function playOneAction(
  pageA: Page,
  pageB: Page,
  rng: () => number,
  recent: string[],
  stalled: Set<string>,
): Promise<FlowCandidate | null> {
  const deadline = Date.now() + 20_000;
  for (;;) {
    const [candidatesA, candidatesB] = await Promise.all([
      collectCandidates(pageA, "p1"),
      collectCandidates(pageB, "p2"),
    ]);
    const candidates = [...candidatesA, ...candidatesB];
    if (candidates.length === 0) {
      let expanded = false;
      for (const page of [pageA, pageB]) {
        const show = page.getByRole("button", { name: "Show decision", exact: true }).first();
        if (await visible(show)) {
          await show.click({ timeout: 3_000 }).catch(() => undefined);
          expanded = true;
          break;
        }
      }
      if (expanded) continue;
      if (Date.now() > deadline) throw new Error("No legal action appeared on either seat");
      await pageA.waitForTimeout(60);
      continue;
    }
    const available = withoutStalled(candidates, stalled);
    if (available.length === 0) {
      if (Date.now() > deadline) throw new Error("Every available action stalled");
      await pageA.waitForTimeout(60);
      continue;
    }
    const choice = chooseFlowAction(available, "greedy", rng, recent);
    if (choice === null) continue;
    const page = choice.role === "p1" ? pageA : pageB;
    if (
      !/^(?:Confirm play|Play here:|Move here:|Hide here:|Hide card|Choose runes|Equip$|Auto pay for |Confirm target|Show decision$)/.test(
        choice.name,
      )
    ) {
      await page.keyboard.press("Escape").catch(() => undefined);
    }
    const before = await quickSignature(page);
    if (!(await clickCandidate(page, choice.name))) {
      stalled.add(choice.key);
      continue;
    }
    const waitDeadline = Date.now() + 5_000;
    let changed = false;
    while (Date.now() < waitDeadline) {
      await page.waitForTimeout(15);
      const after = await quickSignature(page).catch(() => null);
      if (after !== null && after !== before) {
        changed = true;
        break;
      }
    }
    if (!changed) {
      stalled.add(choice.key);
      continue;
    }
    stalled.clear();
    recent.push(choice.key);
    if (recent.length > 8) recent.shift();
    await page.waitForTimeout(20);
    return choice;
  }
}

/** Reads the server→client spectator welcome size with a short-lived WS probe. */
async function probeSpectatorWelcomeBytes(wsUrl: string, code: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const ws = new NodeWebSocket(wsUrl);
    const timer = setTimeout(() => {
      ws.terminate();
      reject(new Error("Spectator probe timed out"));
    }, 10_000);
    ws.on("open", () => {
      ws.send(
        JSON.stringify({
          type: "hello",
          v: 1,
          action: "spectate",
          roomCode: code,
          authToken: e2eAccountToken("acct-spectator-probe"),
        }),
      );
    });
    ws.on("message", (data) => {
      const text = typeof data === "string" ? data : data.toString("utf8");
      let parsed: { type?: string; message?: string } | null = null;
      try {
        parsed = JSON.parse(text) as { type?: string; message?: string };
      } catch {
        return;
      }
      if (parsed?.type === "welcome") {
        clearTimeout(timer);
        const bytes = Buffer.byteLength(text, "utf8");
        ws.close();
        resolve(bytes);
      } else if (parsed?.type === "error") {
        clearTimeout(timer);
        ws.close();
        reject(new Error(`Spectator probe rejected: ${parsed.message ?? "unknown"}`));
      }
    });
    ws.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

async function seqOf(page: Page): Promise<number> {
  const value = await page.evaluate(
    () =>
      document.querySelector<HTMLElement>(
        '[data-testid="match-table"], [data-testid="online-watch"]',
      )?.dataset.seq ?? "-1",
  );
  return Number(value);
}

test.use({
  video: "on",
  trace: "on",
  screenshot: "on",
});

let fixture: OnlineFixture;

test.beforeAll(async () => {
  fixture = await startOnlineFixture({
    env: {
      ONLINE_ACTION_TIMEOUT_MS: "300000",
      ONLINE_DISCONNECT_GRACE_MS: "30000",
      ONLINE_TEST_AUTH_SECRET: E2E_WS_AUTH_SECRET,
    },
  });
});

test.afterAll(async () => {
  await fixture?.stop();
});

test("spectator joins a long match with a >64 KiB welcome and sees the board plus later states", async ({
  browser,
}, testInfo) => {
  test.setTimeout(PLAY_TIMEOUT_MS);
  const openContext = async (): Promise<BrowserContext> => {
    const context = await newAuthedContext(browser);
    await context.addInitScript((wsUrl) => {
      (window as unknown as { __RIFTBOUND_ONLINE_WS_URL__?: string }).__RIFTBOUND_ONLINE_WS_URL__ =
        wsUrl;
    }, fixture.wsUrl);
    return context;
  };
  const contextA: BrowserContext = await openContext();
  const contextB: BrowserContext = await openContext();
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  const framesB = recordFrames(pageB);
  let contextC: BrowserContext | null = null;
  try {
    await pageA.goto(`/online?seed=${SEED}`);
    await openPrivateRoom(pageA);
    await pageA.getByTestId("online-create-name").fill("Ana");
    await pageA.getByTestId("online-create").click();
    await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    const code = (await pageA.getByTestId("online-room-code").textContent())!.trim();
    await selectLobbyDeck(pageA, "starter:annie");
    await pageB.goto(`/online/room/${code}`);
    await expect(pageB.getByTestId("online-lobby")).toBeVisible();
    await selectLobbyDeck(pageB, "starter:garen");
    await pageA.getByTestId("online-ready").click();
    await pageB.getByTestId("online-ready").click();
    await expect(pageA.getByTestId("match-table")).toBeVisible();
    await expect(pageB.getByTestId("match-table")).toBeVisible();
    await passInteractiveSetup(pageA, pageB);

    const rng = createRng(SEED + 1009);
    const recent: string[] = [];
    const stalled = new Set<string>();
    let actions = 0;
    let welcomeBytes = 0;
    for (;;) {
      const choice = await playOneAction(pageA, pageB, rng, recent, stalled);
      if (choice === null) throw new Error("Could not play a setup action");
      actions += 1;
      if (actions % 5 !== 0) continue;
      welcomeBytes = await probeSpectatorWelcomeBytes(fixture.wsUrl, code);
      if (welcomeBytes > TARGET_WELCOME_BYTES) break;
      const statuses = await Promise.all([
        pageA.getByTestId("match-table").getAttribute("data-status"),
        pageB.getByTestId("match-table").getAttribute("data-status"),
      ]);
      if (statuses.every((status) => status === "finished")) {
        throw new Error(
          `Match finished before the spectator welcome passed ${TARGET_WELCOME_BYTES} bytes (${welcomeBytes})`,
        );
      }
    }
    expect(welcomeBytes).toBeGreaterThan(OLD_LIMIT_BYTES);
    expect(welcomeBytes).toBeGreaterThan(TARGET_WELCOME_BYTES);

    // A third context opens /online/watch/<code> mid-match; the old 64 KiB
    // parse dropped this welcome and left the page stuck in the Lobby card.
    contextC = await openContext();
    const pageC = await contextC.newPage();
    const framesC = recordFrames(pageC);
    await pageC.goto(`/online/watch/${code}`);
    await expect(pageC.getByTestId("spectator-table")).toBeVisible();
    await expect(pageC.getByTestId("online-watch-lobby")).toHaveCount(0);
    const seqAtJoin = await seqOf(pageA);
    await expect.poll(() => seqOf(pageC), { timeout: 10_000 }).toBe(seqAtJoin);
    await expect(pageC.getByTestId("online-watch")).not.toHaveAttribute(
      "data-room-status",
      "lobby",
    );
    const welcome = welcomeFrames(framesC.frames).find((record) => record.role === "spectator");
    expect(welcome, "spectator welcome frame").toBeDefined();
    expect(welcome).toHaveProperty("snapshot");
    const welcomeRaw = framesC.frames.find((frame) => {
      try {
        return JSON.parse(frame).type === "welcome";
      } catch {
        return false;
      }
    });
    expect(welcomeRaw).toBeDefined();
    expect(Buffer.byteLength(welcomeRaw!, "utf8")).toBeGreaterThan(OLD_LIMIT_BYTES);
    await testInfo.attach("spectator-long-match-welcome", {
      body: await pageC.screenshot(),
      contentType: "image/png",
    });

    // Next real action on the players must reach the spectator as a `state`.
    let nextSeq = seqAtJoin;
    for (let step = 0; step < 30 && nextSeq === seqAtJoin; step += 1) {
      await playOneAction(pageA, pageB, rng, recent, stalled);
      nextSeq = await seqOf(pageA);
    }
    expect(nextSeq).toBeGreaterThan(seqAtJoin);
    await expect.poll(() => seqOf(pageC), { timeout: 10_000 }).toBe(nextSeq);
    await expect(pageC.getByTestId("spectator-table")).toBeVisible();
    const sawState = framesC.frames.some((frame) => {
      try {
        const parsed = JSON.parse(frame) as { type?: string; seq?: number };
        return parsed.type === "state" && parsed.seq === nextSeq;
      } catch {
        return false;
      }
    });
    expect(sawState, "spectator received the following state frame").toBe(true);

    // Player resume after reload also carries a >64 KiB welcome snapshot.
    const framesBeforeReload = framesB.frames.length;
    await pageB.reload();
    await expect(pageB.getByTestId("match-table")).toBeVisible();
    await expect(pageB.getByTestId("match-table")).toHaveAttribute("data-seq", String(nextSeq));
    const resumeFrames = framesB.frames.slice(framesBeforeReload);
    const resumeWelcome = welcomeFrames(resumeFrames).find((record) => record.role === "player");
    expect(resumeWelcome, "player resume welcome frame").toBeDefined();
    const resumeRaw = resumeFrames.find((frame) => {
      try {
        const parsed = JSON.parse(frame) as { type?: string; role?: string };
        return parsed.type === "welcome" && parsed.role === "player";
      } catch {
        return false;
      }
    });
    expect(resumeRaw, "player resume welcome raw frame").toBeDefined();
    expect(Buffer.byteLength(resumeRaw!, "utf8")).toBeGreaterThan(OLD_LIMIT_BYTES);
    const seqAfterReload = await seqOf(pageB);
    await expect.poll(() => seqOf(pageC), { timeout: 10_000 }).toBe(seqAfterReload);
    await testInfo.attach("spectator-long-match-resumed", {
      body: await pageC.screenshot(),
      contentType: "image/png",
    });
  } finally {
    await contextC?.close().catch(() => undefined);
    await contextA.close().catch(() => undefined);
    await contextB.close().catch(() => undefined);
  }
});
