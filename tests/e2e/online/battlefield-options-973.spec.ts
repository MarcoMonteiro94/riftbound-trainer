/**
 * E2E online do #973: na fase "Choose your battlefield" as opções mostram o
 * nome legível e a arte real do battlefield (como na prática), em desktop e
 * mobile, sem scroll. Os frames WS de cada assento não carregam defs nem
 * opções de setup do oponente.
 */

import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
} from "@playwright/test";
import {
  newAuthedContext,
  startOnlineFixture,
  type OnlineFixture,
  openPrivateRoom,
  selectLobbyDeck,
} from "./fixture";

let fixture: OnlineFixture;

test.beforeAll(async () => {
  fixture = await startOnlineFixture();
});

test.afterAll(async () => {
  await fixture.stop();
});

test.use({
  video: "on-first-retry",
  trace: "on-first-retry",
  screenshot: "only-on-failure",
});

const SEED = 7;

interface Battlefield {
  readonly defId: string;
  readonly name: string;
}

const OPTIONS: Readonly<Record<"p1" | "p2", readonly Battlefield[]>> = {
  p1: [
    { defId: "void-gate", name: "Void Gate" },
    { defId: "windswept-hillock", name: "Windswept Hillock" },
    { defId: "grove-of-the-god-willow", name: "Grove of the God-Willow" },
  ],
  p2: [
    { defId: "trifarian-war-camp", name: "Trifarian War Camp" },
    { defId: "altar-to-unity", name: "Altar to Unity" },
    { defId: "navori-fighting-pit", name: "Navori Fighting Pit" },
  ],
};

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

interface SetupViewFrame {
  readonly setup?: {
    readonly options?: Partial<Record<"p1" | "p2", readonly string[]>>;
    readonly picks?: Partial<Record<"p1" | "p2", number | null>>;
  };
}

interface SnapshotFrame {
  readonly view?: SetupViewFrame;
  readonly defs?: Readonly<Record<string, unknown>>;
}

function expectFramesClean(recorder: FrameRecorder, seat: "p1" | "p2"): void {
  const opponent = seat === "p1" ? "p2" : "p1";
  const own = OPTIONS[seat];
  const opponentOptions = OPTIONS[opponent];
  expect(recorder.frames.length, `${seat} received WS frames`).toBeGreaterThan(0);
  const sawOwnDefs = new Set<string>();
  let sawSetupSnapshot = false;

  for (const frame of recorder.frames) {
    for (const forbidden of opponentOptions) {
      expect(frame, `${seat} frame leaked opponent battlefield ${forbidden.name}`).not.toContain(
        forbidden.name,
      );
      expect(frame, `${seat} frame leaked opponent def ${forbidden.defId}`).not.toContain(
        forbidden.defId,
      );
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(frame);
    } catch {
      continue;
    }
    if (typeof parsed !== "object" || parsed === null) continue;
    const record = parsed as {
      readonly type?: string;
      readonly snapshot?: SnapshotFrame;
      readonly view?: SetupViewFrame;
      readonly defsAdded?: Readonly<Record<string, unknown>>;
    };
    const snapshots: SnapshotFrame[] = [];
    if (record.snapshot !== undefined) snapshots.push(record.snapshot);
    if (record.view !== undefined) {
      snapshots.push({ view: record.view, defs: record.defsAdded });
    }
    for (const snapshot of snapshots) {
      const setup = snapshot.view?.setup;
      if (setup !== undefined) {
        sawSetupSnapshot = true;
        expect(
          setup.options?.[opponent] ?? [],
          `${seat} frame setup options of ${opponent}`,
        ).toEqual([]);
        expect(setup.picks?.[opponent] ?? null, `${seat} frame pick of ${opponent}`).toBeNull();
      }
      for (const defId of Object.keys(snapshot.defs ?? {})) {
        expect(
          opponentOptions.some((option) => option.defId === defId),
          `${seat} frame defs leaked opponent ${defId}`,
        ).toBe(false);
        if (own.some((option) => option.defId === defId)) sawOwnDefs.add(defId);
      }
    }
    if (record.type === "matchStart" && record.snapshot !== undefined) {
      for (const option of own) {
        expect(
          record.snapshot.defs?.[option.defId],
          `${seat} matchStart snapshot carries ${option.defId}`,
        ).toBeDefined();
      }
    }
  }

  expect(sawSetupSnapshot, `${seat} saw a setup frame`).toBe(true);
  expect([...sawOwnDefs].sort(), `${seat} frames carried its own battlefield defs`).toEqual(
    own.map((option) => option.defId).sort(),
  );
}

async function expectNoPageScroll(page: Page, label: string): Promise<void> {
  const metrics = await page.evaluate(() => {
    const doc = document.documentElement;
    const body = document.body;
    return {
      vw: window.innerWidth,
      vh: window.innerHeight,
      docW: doc.scrollWidth,
      docH: doc.scrollHeight,
      bodyW: body.scrollWidth,
      bodyH: body.scrollHeight,
      scrollX: window.scrollX,
      scrollY: window.scrollY,
    };
  });
  expect(metrics.docW, `${label}: document scrollWidth`).toBeLessThanOrEqual(metrics.vw);
  expect(metrics.docH, `${label}: document scrollHeight`).toBeLessThanOrEqual(metrics.vh);
  expect(metrics.bodyW, `${label}: body scrollWidth`).toBeLessThanOrEqual(metrics.vw);
  expect(metrics.bodyH, `${label}: body scrollHeight`).toBeLessThanOrEqual(metrics.vh);
  expect(metrics.scrollX, `${label}: horizontal page scroll`).toBe(0);
  expect(metrics.scrollY, `${label}: vertical page scroll`).toBe(0);
}

async function expectBattlefieldOptions(
  page: Page,
  seat: "p1" | "p2",
  label: string,
): Promise<void> {
  const pick = page.getByTestId("battlefield-pick");
  await expect(pick, `${label}: battlefield step`).toBeVisible();
  await expect(pick.getByRole("heading", { name: "Choose your battlefield" })).toBeVisible();
  const buttons = pick.locator("[data-battlefield-index]");
  await expect(buttons, `${label}: three options`).toHaveCount(OPTIONS[seat].length);

  for (const [index, option] of OPTIONS[seat].entries()) {
    const button = buttons.nth(index);
    await expect(button.locator("span").last(), `${label}: option ${index} name`).toHaveText(
      option.name,
    );
    await expect(button, `${label}: option ${index} readable name`).not.toContainText(option.defId);
    const img = button.locator("img");
    await expect(img, `${label}: option ${index} art`).toHaveCount(1);
    const src = await img.getAttribute("src");
    expect(src, `${label}: option ${index} art src`).toBeTruthy();
    expect(decodeURIComponent(src!), `${label}: option ${index} art of ${option.defId}`).toContain(
      option.defId,
    );
    await expect
      .poll(
        () =>
          img.evaluate(
            (image) =>
              (image as HTMLImageElement).complete && (image as HTMLImageElement).naturalWidth > 0,
          ),
        { message: `${label}: option ${index} art loaded` },
      )
      .toBe(true);
  }
  for (const option of OPTIONS[seat]) {
    const texts = await pick.locator("[data-battlefield-index]").allTextContents();
    for (const text of texts) {
      expect(text, `${label}: no kebab-case defId`).not.toBe(option.defId);
    }
  }
}

const click = (locator: Locator, mobile: boolean) => (mobile ? locator.tap() : locator.click());

async function startSetup(
  browser: Browser,
  viewport: { width: number; height: number },
  mobile: boolean,
): Promise<{
  readonly contextA: BrowserContext;
  readonly contextB: BrowserContext;
  readonly pageA: Page;
  readonly pageB: Page;
  readonly framesA: FrameRecorder;
  readonly framesB: FrameRecorder;
}> {
  const contextOptions = mobile
    ? { viewport, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }
    : { viewport };
  const contextA = await newAuthedContext(browser, contextOptions);
  const contextB = await newAuthedContext(browser, contextOptions);
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  const framesA = recordFrames(pageA);
  const framesB = recordFrames(pageB);

  await pageA.goto(`/online?seed=${SEED}`);
  await openPrivateRoom(pageA);
  await pageA.getByTestId("online-create-name").fill("Ana");
  await click(pageA.getByTestId("online-create"), mobile);
  await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
  const code = (await pageA.getByTestId("online-room-code").textContent())!.trim();

  await pageB.goto(`/online/room/${code}`);
  await expect(pageB.getByTestId("online-lobby")).toBeVisible();
  await selectLobbyDeck(pageA, "starter:annie");
  await selectLobbyDeck(pageB, "starter:garen");
  await click(pageA.getByTestId("online-ready"), mobile);
  await click(pageB.getByTestId("online-ready"), mobile);

  await expect(pageA.getByTestId("battlefield-pick")).toBeVisible();
  await expect(pageB.getByTestId("battlefield-pick")).toBeVisible();
  return { contextA, contextB, pageA, pageB, framesA, framesB };
}

for (const { label, viewport, mobile } of [
  { label: "desktop-1440x900", viewport: { width: 1440, height: 900 }, mobile: false },
  { label: "mobile-390x844", viewport: { width: 390, height: 844 }, mobile: true },
  { label: "mobile-360x740", viewport: { width: 360, height: 740 }, mobile: true },
]) {
  test(`${label}: battlefield options show readable names, real art and no opponent leak`, async ({
    browser,
  }, testInfo) => {
    test.setTimeout(150_000);
    const { contextA, contextB, pageA, pageB, framesA, framesB } = await startSetup(
      browser,
      viewport,
      mobile,
    );
    try {
      await expectBattlefieldOptions(pageA, "p1", `${label} p1`);
      await expectBattlefieldOptions(pageB, "p2", `${label} p2`);
      await expectNoPageScroll(pageA, `${label} p1`);
      await expectNoPageScroll(pageB, `${label} p2`);

      await testInfo.attach(`${label}-p1`, {
        body: await pageA.screenshot(),
        contentType: "image/png",
      });
      await testInfo.attach(`${label}-p2`, {
        body: await pageB.screenshot(),
        contentType: "image/png",
      });

      expectFramesClean(framesA, "p1");
      expectFramesClean(framesB, "p2");

      // A pick advances both tables without leaking the secret options or pick
      // into the opponent's state frames.
      await pageA
        .getByTestId("battlefield-pick")
        .locator("[data-battlefield-index]")
        .first()
        .click();
      await expect(pageA.getByTestId("match-table")).toHaveAttribute("data-seq", "1");
      await expect(pageB.getByTestId("match-table")).toHaveAttribute("data-seq", "1");
      expectFramesClean(framesA, "p1");
      expectFramesClean(framesB, "p2");
    } finally {
      await contextA.close();
      await contextB.close();
    }
  });
}
