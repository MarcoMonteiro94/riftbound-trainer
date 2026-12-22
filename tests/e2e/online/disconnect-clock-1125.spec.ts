/**
 * E2E do #1125: com timeout de ação maior que a carência, fechar o assento B
 * precisa atualizar o relógio do oponente na mesa de A (e no espectador) para
 * o deadline de carência sem A agir; reabrir B dentro da carência precisa
 * rearmar o clock de ação sem ação de ninguém. Dois contextos jogam via UI
 * (Annie × Garen, seed 7, setup interativo) e um terceiro assiste.
 */

import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { newAuthedContext, openPrivateRoom, selectLobbyDeck, startOnlineFixture } from "./fixture";

test.use({
  video: "on-first-retry",
  trace: "on-first-retry",
  screenshot: "only-on-failure",
});

const SEED = 7;
const ACTION_TIMEOUT_MS = 60_000;
const GRACE_MS = 15_000;
const GRACE_SECONDS = GRACE_MS / 1_000;
const ACTION_SECONDS = ACTION_TIMEOUT_MS / 1_000;

interface ClockRead {
  readonly you: string | null;
  readonly opponent: string | null;
  readonly seq: string | null;
}

async function readClocks(
  page: Page,
  rootSelector: string,
  seqSelector: string,
): Promise<ClockRead> {
  return page.evaluate(
    ({ root, seqRoot }) => {
      const scope = document.querySelector(root);
      const you = scope?.querySelector(
        '[data-testid="player-plate-you"] [data-testid="player-clock"]',
      );
      const opponent = scope?.querySelector(
        '[data-testid="player-plate-opponent"] [data-testid="player-clock"]',
      );
      return {
        you: (you?.textContent ?? null)?.trim() ?? null,
        opponent: (opponent?.textContent ?? null)?.trim() ?? null,
        seq: document.querySelector(seqRoot)?.getAttribute("data-seq") ?? null,
      };
    },
    { root: rootSelector, seqRoot: seqSelector },
  );
}

function secondsOf(text: string | null): number {
  if (text === null) return Number.NaN;
  const match = /^(\d+):(\d{2})$/.exec(text);
  if (match === null) return Number.NaN;
  return Number(match[1]) * 60 + Number(match[2]);
}

async function seatSeconds(
  page: Page,
  rootSelector: string,
  seqSelector: string,
  side: "you" | "opponent",
) {
  const clocks = await readClocks(page, rootSelector, seqSelector);
  return secondsOf(clocks[side]);
}

const MATCH_ROOT = '[data-testid="match-table"]';
const WATCH_ROOT = '[data-testid="spectator-table"]';
const WATCH_SEQ = '[data-testid="online-watch"]';
const MATCH_SEQ = '[data-testid="match-table"]';

test("disconnect and reconnect update both seats' and the spectator's clocks without an action", async ({
  browser,
}, testInfo) => {
  test.setTimeout(120_000);
  const fixture = await startOnlineFixture({
    env: {
      ONLINE_ACTION_TIMEOUT_MS: String(ACTION_TIMEOUT_MS),
      ONLINE_DISCONNECT_GRACE_MS: String(GRACE_MS),
    },
  });
  let contextA: BrowserContext | null = null;
  let contextB: BrowserContext | null = null;
  let contextC: BrowserContext | null = null;
  try {
    contextA = await newAuthedContext(browser);
    contextB = await newAuthedContext(browser);
    contextC = await newAuthedContext(browser);
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();
    const pageC = await contextC.newPage();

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
    await expect(pageA.getByTestId("match-table")).toHaveAttribute("data-seq", "0");
    await expect(pageA.getByTestId("battlefield-pick")).toBeVisible();

    await pageC.goto(`/online/watch/${code}`);
    await expect(pageC.getByTestId("spectator-table")).toBeVisible();
    await expect(pageC.getByTestId("online-watch")).toHaveAttribute("data-seq", "0");

    // Both seats and the spectator start on the action deadline.
    expect(secondsOf((await readClocks(pageA, MATCH_ROOT, MATCH_SEQ)).opponent)).toBeGreaterThan(
      GRACE_SECONDS + 20,
    );
    expect(secondsOf((await readClocks(pageC, WATCH_ROOT, WATCH_SEQ)).opponent)).toBeGreaterThan(
      GRACE_SECONDS + 20,
    );

    await pageB.close();
    await expect(pageA.getByTestId("presence-notice")).toContainText(/disconnected/i);

    // Present seat A sees B's grace countdown without acting (seq stays 0).
    await expect
      .poll(() => seatSeconds(pageA, MATCH_ROOT, MATCH_SEQ, "opponent"), {
        timeout: 10_000,
        intervals: [100, 100, 200],
      })
      .toBeLessThanOrEqual(GRACE_SECONDS);
    const aAfterDisconnect = await readClocks(pageA, MATCH_ROOT, MATCH_SEQ);
    expect(aAfterDisconnect.seq).toBe("0");
    expect(secondsOf(aAfterDisconnect.opponent)).toBeGreaterThan(0);

    // The spectator sees the same grace deadline for the absent seat.
    await expect
      .poll(() => seatSeconds(pageC, WATCH_ROOT, WATCH_SEQ, "opponent"), {
        timeout: 10_000,
        intervals: [100, 100, 200],
      })
      .toBeLessThanOrEqual(GRACE_SECONDS);
    const watchAfterDisconnect = await readClocks(pageC, WATCH_ROOT, WATCH_SEQ);
    expect(secondsOf(watchAfterDisconnect.opponent)).toBeGreaterThan(0);

    // The clock counts down inside the grace, not the old action deadline.
    await pageA.waitForTimeout(1_500);
    const aLater = await readClocks(pageA, MATCH_ROOT, MATCH_SEQ);
    expect(secondsOf(aLater.opponent)).toBeLessThan(secondsOf(aAfterDisconnect.opponent));
    expect(secondsOf(aLater.opponent)).toBeLessThanOrEqual(GRACE_SECONDS);
    expect(aLater.seq).toBe("0");
    await testInfo.attach("disconnected-grace-clock", {
      body: await pageA.screenshot(),
      contentType: "image/png",
    });
    await testInfo.attach("disconnected-grace-clock-spectator", {
      body: await pageC.screenshot(),
      contentType: "image/png",
    });

    // B reopens inside the grace: A and the spectator see the rearmed action deadline.
    const pageB2 = await contextB.newPage();
    await pageB2.goto(`/online/room/${code}`);
    await expect(pageB2.getByTestId("match-table")).toBeVisible();
    await expect(pageB2.getByTestId("match-table")).toHaveAttribute("data-seq", "0");
    await expect(pageA.getByTestId("presence-notice")).toHaveCount(0);

    await expect
      .poll(() => seatSeconds(pageA, MATCH_ROOT, MATCH_SEQ, "opponent"), {
        timeout: 10_000,
        intervals: [100, 100, 200],
      })
      .toBeGreaterThan(GRACE_SECONDS + 20);
    await expect
      .poll(() => seatSeconds(pageC, WATCH_ROOT, WATCH_SEQ, "opponent"), {
        timeout: 10_000,
        intervals: [100, 100, 200],
      })
      .toBeGreaterThan(GRACE_SECONDS + 20);

    const bClocks = await readClocks(pageB2, MATCH_ROOT, MATCH_SEQ);
    expect(bClocks.seq).toBe("0");
    expect(secondsOf(bClocks.you)).toBeGreaterThan(GRACE_SECONDS + 20);
    expect((await readClocks(pageA, MATCH_ROOT, MATCH_SEQ)).seq).toBe("0");
    expect(ACTION_SECONDS).toBeGreaterThan(GRACE_SECONDS);
    await testInfo.attach("reconnected-action-clock", {
      body: await pageA.screenshot(),
      contentType: "image/png",
    });
    await testInfo.attach("reconnected-action-clock-spectator", {
      body: await pageC.screenshot(),
      contentType: "image/png",
    });
    await pageB2.close();
  } finally {
    await contextC?.close().catch(() => undefined);
    await contextA?.close().catch(() => undefined);
    await contextB?.close().catch(() => undefined);
    await fixture.stop();
  }
});
