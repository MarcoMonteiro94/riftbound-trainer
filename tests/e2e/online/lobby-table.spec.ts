/**
 * E2E de lobby e mesa online (F7 I4, seção 14 de docs/online-architecture.md):
 * dois contextos criam/entram por link, veem código/presença, clicam Ready com
 * os starters default, caem no setup interativo/mesa com o oponente oculto, e
 * um reload/reconexão mantém assento e snapshot. Frames WS de cada assento são
 * varridos para garantir que nenhum nome de carta oculta do oponente vaza.
 */

import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import {
  newAuthedContext,
  startOnlineFixture,
  type OnlineFixture,
  openPrivateRoom,
} from "./fixture";

let fixture: OnlineFixture;

test.beforeAll(async () => {
  fixture = await startOnlineFixture();
});

test.afterAll(async () => {
  await fixture.stop();
});

const OPPONENT_ONLY_NAMES: Readonly<Record<"p1" | "p2", readonly string[]>> = {
  // p1 (Annie default) must never receive Garen-only card names.
  p1: [
    "Daring Poro",
    "Crackshot Corsair",
    "First Mate",
    "Faithful Manufactor",
    "Noxian Drummer",
    "Vanguard Sergeant",
    "Dune Drake",
    "Petty Officer",
    "Vanguard Attendant",
    "Confront",
    "Back to Back",
    "Decisive Strike",
    "Recruit the Vanguard",
    "Garen - Rugged",
  ],
  // p2 (Garen default) must never receive Annie-only card names.
  p2: [
    "Pouty Poro",
    "Mystic Poro",
    "Traveling Merchant",
    "Sneaky Deckhand",
    "Maddened Marauder",
    "Sai Scout",
    "Tibbers",
    "Gust",
    "Incinerate",
    "Flash",
    "Morbid Return",
    "Disintegrate",
    "Firestorm",
    "Annie - Stubborn",
  ],
};

interface FrameRecorder {
  readonly frames: string[];
  readonly socketUrls: string[];
}

function recordFrames(page: Page): FrameRecorder {
  const recorder: FrameRecorder = { frames: [], socketUrls: [] };
  page.on("websocket", (socket) => {
    recorder.socketUrls.push(socket.url());
    socket.on("framereceived", (frame) => {
      const payload = frame.payload;
      recorder.frames.push(typeof payload === "string" ? payload : String(payload));
    });
  });
  return recorder;
}

interface FrameView {
  readonly cards?: Record<string, { defId?: string }>;
  readonly players?: Record<string, { hand?: string[] }>;
}

function expectNoOpponentLeak(recorder: FrameRecorder, seat: "p1" | "p2"): void {
  const frames = recorder.frames.filter((frame) => {
    try {
      const parsed = JSON.parse(frame) as { type?: string };
      return (
        parsed.type === "welcome" ||
        parsed.type === "matchStart" ||
        parsed.type === "state" ||
        parsed.type === "room" ||
        parsed.type === "presence"
      );
    } catch {
      return false;
    }
  });
  expect(frames.length, `${seat} received online frames`).toBeGreaterThan(0);
  const forbidden = OPPONENT_ONLY_NAMES[seat];
  for (const frame of frames) {
    for (const name of forbidden) {
      expect(frame, `${seat} frame leaked hidden card ${name}`).not.toContain(name);
    }
  }
  // Hidden card instances in every snapshot/state frame carry the placeholder defId.
  for (const frame of recorder.frames) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(frame);
    } catch {
      continue;
    }
    const message = parsed as { snapshot?: { view?: FrameView }; view?: FrameView };
    const view = message.snapshot?.view ?? message.view;
    if (!view) continue;
    const other = seat === "p1" ? "p2" : "p1";
    for (const cardId of view.players?.[other]?.hand ?? []) {
      expect(view.cards?.[cardId]?.defId, `${seat} sees ${other} hand card def`).toBe("__hidden__");
    }
  }
}

async function hiddenOpponentInDom(page: Page, seat: "p1" | "p2"): Promise<void> {
  const text = await page.evaluate(() => {
    const area = document.querySelector('[data-area="opponent"]');
    return area?.textContent ?? "";
  });
  for (const name of OPPONENT_ONLY_NAMES[seat]) {
    expect(text, `opponent area shows hidden ${name}`).not.toContain(name);
  }
}

test("two contexts create/join, ready with default starters, reach the table and resume after reload", async ({
  browser,
}) => {
  const contextA: BrowserContext = await newAuthedContext(browser);
  const contextB: BrowserContext = await newAuthedContext(browser);
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  const framesA = recordFrames(pageA);
  const framesB = recordFrames(pageB);

  // A creates a room with a fixed seed from the hub.
  await pageA.goto("/online?seed=7");
  await openPrivateRoom(pageA);
  await pageA.getByTestId("online-create-name").fill("Ana");
  await pageA.getByTestId("online-create").click();
  await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
  const code = (await pageA.getByTestId("online-room-code").textContent())!.trim();
  expect(code).toMatch(/^[A-Z2-9]{4,16}$/);
  await expect(pageA.getByTestId("online-lobby")).toBeVisible();
  await expect(pageA.getByTestId("online-seat-p1")).toContainText("Ana");
  await expect(pageA.getByTestId("online-lobby-status")).toContainText(
    "Waiting for an opponent to join",
  );

  // The token is kept in sessionStorage, never in the URL.
  const storedA = await pageA.evaluate(
    (roomCode) => window.localStorage.getItem(`riftbound.online.session.${roomCode}`),
    code,
  );
  expect(storedA).not.toBeNull();
  expect(JSON.parse(storedA!) as { token: string; seat: string }).toMatchObject({
    seat: "p1",
  });

  // B joins by the room link directly.
  await pageB.goto(`/online/room/${code}`);
  await expect(pageB.getByTestId("online-lobby")).toBeVisible();
  await expect(pageB.getByTestId("online-seat-p2")).toContainText("Player 2");
  await expect(pageA.getByTestId("online-seat-p2")).toContainText("Player 2");
  await expect(pageA.getByTestId("online-lobby-status")).toContainText("Your opponent is here");
  await expect(pageB.getByTestId("online-seat-p1")).toContainText("Ana");
  expect(framesA.socketUrls.some((url) => url.includes(`:${fixture.port}`))).toBe(true);
  expect(framesB.socketUrls.some((url) => url.includes(`:${fixture.port}`))).toBe(true);

  // Both ready with the default starters: p1 Annie, p2 Garen.
  await expect(pageA.getByTestId("online-lobby")).toContainText("Annie – Dark Child");
  await expect(pageB.getByTestId("online-lobby")).toContainText("Garen – Might of Demacia");
  await pageA.getByTestId("online-ready").click();
  await expect(pageA.getByTestId("online-lobby-status")).toContainText(
    "Waiting for Player 2 to get ready",
  );
  await expect(pageB.getByTestId("online-lobby-status")).toContainText("Ana is ready");
  await pageB.getByTestId("online-ready").click();

  // Both fall into the interactive setup over the real table.
  await expect(pageA.getByTestId("match-table")).toBeVisible();
  await expect(pageB.getByTestId("match-table")).toBeVisible();
  await expect(pageA.getByTestId("battlefield-pick")).toBeVisible();
  await expect(pageB.getByTestId("battlefield-pick")).toBeVisible();
  await expect(pageA.locator("h1")).toHaveText("Online");
  await expect(pageA.getByTestId("match-source")).toContainText(`Room ${code}`);
  await expect(pageA.getByTestId("match-source")).toContainText("Seed 7");
  await expect(pageA.getByTestId("active-seat")).toHaveText("Player 1");
  await expect(pageB.getByTestId("active-seat")).toHaveText("Player 2");
  await expect(pageA.getByTestId("match-table")).toHaveAttribute("data-seat", "p1");
  await expect(pageB.getByTestId("match-table")).toHaveAttribute("data-seat", "p2");
  // Hands are rendered; opponent hand stays hidden.
  await expect(pageA.locator('[data-area="hand"]')).toBeVisible();
  await expect(pageB.locator('[data-area="hand"]')).toBeVisible();
  await hiddenOpponentInDom(pageA, "p1");
  await hiddenOpponentInDom(pageB, "p2");

  // A picks a battlefield (seq 1); both tables see the same snapshot.
  await pageA.getByTestId("battlefield-pick").locator("[data-battlefield-index]").first().click();
  await expect(pageA.getByTestId("match-table")).toHaveAttribute("data-seq", "1");
  await expect(pageB.getByTestId("match-table")).toHaveAttribute("data-seq", "1");

  // A reloads: sessionStorage token resumes the same seat and snapshot.
  await pageA.reload();
  await expect(pageA.getByTestId("match-table")).toBeVisible();
  await expect(pageA.getByTestId("match-table")).toHaveAttribute("data-seat", "p1");
  await expect(pageA.getByTestId("match-table")).toHaveAttribute("data-seq", "1");
  await expect(pageA.getByTestId("match-source")).toContainText(`Room ${code}`);
  const storedAfterReload = await pageA.evaluate(
    (roomCode) => window.localStorage.getItem(`riftbound.online.session.${roomCode}`),
    code,
  );
  expect(storedAfterReload).toBe(storedA);

  // Neither seat's WS frames leaked the opponent's hidden cards.
  expectNoOpponentLeak(framesA, "p1");
  expectNoOpponentLeak(framesB, "p2");
  await hiddenOpponentInDom(pageA, "p1");
  await hiddenOpponentInDom(pageB, "p2");

  await contextA.close();
  await contextB.close();
});
