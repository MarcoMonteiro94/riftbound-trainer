/**
 * E2E online do #1276: em partida real com espectador, o aviso de desconexão
 * do oponente fica no topo e o cabeçalho do espectador permanece inteiro
 * dentro do painel no desktop (1440x900 e 1280x720, dark e light), sem scroll
 * e sem mudar as medidas de `board-scale` (#597). No celular (390x844,
 * 360x740 e 844x390), com os dois relógios (ação e carência), as duas placas
 * se distinguem: "Player 1"/"Player 2" aparecem inteiros no espectador e
 * nomes longos com o mesmo começo mantêm finais diferentes. Nome, status e
 * relógio seguem sem sobreposição (#1272).
 */

import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import {
  newAuthedContext,
  startOnlineFixture,
  type OnlineFixture,
  openPrivateRoom,
  selectLobbyDeck,
} from "./fixture";
import { passSetup } from "./setup";

let fixture: OnlineFixture;

test.beforeAll(async () => {
  fixture = await startOnlineFixture({
    env: { ONLINE_ACTION_TIMEOUT_MS: "600000", ONLINE_DISCONNECT_GRACE_MS: "60000" },
  });
});

test.afterAll(async () => {
  await fixture?.stop();
});

const SEED = 7;
const LONG_NAME_A = "Maria Fernanda Albuquerq";
const LONG_NAME_B = "Bartholomew Maximilian";
const LONG_PREFIX_A = "Maria Fernanda Albuquerq";
const LONG_PREFIX_B = "Maria Fernanda Silveira";
const DESKTOP_VIEWPORTS = [
  { name: "1440x900", width: 1440, height: 900 },
  { name: "1280x720", width: 1280, height: 720 },
] as const;
const MOBILE_VIEWPORTS = [
  { name: "390x844", width: 390, height: 844 },
  { name: "360x740", width: 360, height: 740 },
  { name: "844x390", width: 844, height: 390 },
] as const;
const THEMES = ["dark", "light"] as const;

async function newContext(
  browser: Browser,
  viewport: { width: number; height: number },
): Promise<BrowserContext> {
  const context = await newAuthedContext(browser, { viewport });
  await context.addInitScript(
    ({ wsUrl }) => {
      (window as unknown as { __RIFTBOUND_ONLINE_WS_URL__?: string }).__RIFTBOUND_ONLINE_WS_URL__ =
        wsUrl;
    },
    { wsUrl: fixture.wsUrl },
  );
  return context;
}

async function setTheme(page: Page, theme: (typeof THEMES)[number]): Promise<void> {
  await page.evaluate((next) => {
    document.documentElement.setAttribute("data-theme", next);
  }, theme);
  await page.waitForTimeout(40);
}

async function expectNoScroll(page: Page, label: string): Promise<void> {
  const scroll = await page.evaluate(() => ({
    width: document.documentElement.scrollWidth,
    height: document.documentElement.scrollHeight,
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
    x: window.scrollX,
    y: window.scrollY,
  }));
  expect(scroll.width, `${label}: horizontal scroll`).toBeLessThanOrEqual(scroll.innerWidth);
  expect(scroll.height, `${label}: vertical scroll`).toBeLessThanOrEqual(scroll.innerHeight);
  expect(scroll.x, `${label}: scrollX`).toBe(0);
  expect(scroll.y, `${label}: scrollY`).toBe(0);
}

interface BoxRead {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly width: number;
  readonly height: number;
}

function overlaps(a: BoxRead, b: BoxRead): boolean {
  const width = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const height = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return width > 0.5 && height > 0.5;
}

function inside(inner: BoxRead, outer: BoxRead): boolean {
  return (
    inner.left >= outer.left - 1 &&
    inner.top >= outer.top - 1 &&
    inner.right <= outer.right + 1 &&
    inner.bottom <= outer.bottom + 1
  );
}

interface PlateRead {
  readonly side: string;
  readonly plate: BoxRead;
  readonly name: BoxRead;
  readonly task: BoxRead | null;
  readonly clock: BoxRead | null;
  readonly nameText: string;
  readonly visibleName: string;
  readonly taskText: string | null;
  readonly clockText: string | null;
  readonly taskClipped: boolean;
  readonly nameClipped: boolean;
  readonly direction: string;
  readonly spectator: string | null;
}

async function readPlates(page: Page): Promise<readonly PlateRead[]> {
  return page.evaluate(() => {
    const roundValue = (value: number) => Math.round(value * 100) / 100;
    const box = (rect: DOMRect) => ({
      left: roundValue(rect.left),
      top: roundValue(rect.top),
      right: roundValue(rect.right),
      bottom: roundValue(rect.bottom),
      width: roundValue(rect.width),
      height: roundValue(rect.height),
    });
    const visibleText = (element: HTMLElement): string => {
      const text = element.textContent ?? "";
      const node = element.firstChild;
      if (node === null) return "";
      const elementBox = element.getBoundingClientRect();
      const range = document.createRange();
      let visible = "";
      for (let index = 0; index < text.length; index += 1) {
        range.setStart(node, index);
        range.setEnd(node, index + 1);
        const rects = [...range.getClientRects()];
        if (
          rects.some(
            (rect) =>
              rect.width > 0 &&
              rect.height > 0 &&
              rect.left >= elementBox.left - 0.5 &&
              rect.right <= elementBox.right + 0.5,
          )
        ) {
          visible += text[index];
        }
      }
      return visible;
    };
    const result: PlateRead[] = [];
    for (const plateElement of document.querySelectorAll<HTMLElement>(
      '[data-testid^="player-plate-"]',
    )) {
      const side = plateElement.dataset.testid!.replace("player-plate-", "");
      const name = plateElement.querySelector<HTMLElement>('[data-testid="player-name"]');
      const task = plateElement.querySelector<HTMLElement>('[data-testid="player-task"]');
      const clock = plateElement.querySelector<HTMLElement>('[data-testid="player-clock"]');
      if (name === null) {
        throw new Error(`plate ${side} is missing name`);
      }
      result.push({
        side,
        plate: box(plateElement.getBoundingClientRect()),
        name: box(name.getBoundingClientRect()),
        task: task === null ? null : box(task.getBoundingClientRect()),
        clock: clock === null ? null : box(clock.getBoundingClientRect()),
        nameText: name.textContent ?? "",
        visibleName: visibleText(name),
        taskText: task === null ? null : (task.dataset.label ?? ""),
        clockText: clock === null ? null : (clock.textContent?.trim() ?? ""),
        taskClipped: task === null ? false : task.scrollWidth > task.clientWidth + 1,
        nameClipped: name.scrollWidth > name.clientWidth + 1,
        direction: getComputedStyle(name).direction,
        spectator: plateElement.dataset.spectator ?? null,
      });
    }
    return result;
  });
}

function expectPlatesHealthy(
  plates: readonly PlateRead[],
  label: string,
  requireTask = true,
): void {
  expect(plates.length, `${label}: plate count`).toBe(2);
  for (const plate of plates) {
    const at = `${label} ${plate.side}`;
    expect(plate.nameText.length, `${at}: name text`).toBeGreaterThan(0);
    if (requireTask) {
      expect(plate.task, `${at}: task present`).not.toBeNull();
      expect(plate.taskText?.length ?? 0, `${at}: task text`).toBeGreaterThan(0);
    }
    expect(plate.clock, `${at}: clock present`).not.toBeNull();
    expect(plate.clockText, `${at}: clock text`).toMatch(/^\d+:\d{2}$/);
    if (plate.task !== null) {
      expect(overlaps(plate.name, plate.task), `${at}: name overlaps task`).toBe(false);
    }
    expect(overlaps(plate.name, plate.clock!), `${at}: name overlaps clock`).toBe(false);
    expect(inside(plate.name, plate.plate), `${at}: name leaves plate`).toBe(true);
    expect(inside(plate.clock!, plate.plate), `${at}: clock leaves plate`).toBe(true);
    expect(plate.taskClipped, `${at}: task is clipped`).toBe(false);
    expect(plate.visibleName.length, `${at}: visible name`).toBeGreaterThan(0);
  }
  const you = plates.find((plate) => plate.side === "you")!;
  const opponent = plates.find((plate) => plate.side === "opponent")!;
  expect(you.nameText, `${label}: names must differ`).not.toBe(opponent.nameText);
}

interface DesktopMetrics {
  readonly header: BoxRead;
  readonly panel: BoxRead;
  readonly noticeRail: BoxRead;
  readonly notice: BoxRead | null;
  readonly headerChildren: readonly { readonly name: string; readonly box: BoxRead }[];
  readonly field: BoxRead;
  readonly boardScale: string;
  readonly opponentPlate: BoxRead;
  readonly opponentClock: BoxRead | null;
  readonly opponentTrack: BoxRead;
}

async function readDesktop(page: Page): Promise<DesktopMetrics> {
  return page.evaluate(() => {
    const roundValue = (value: number) => Math.round(value * 100) / 100;
    const boxOf = (element: Element): BoxRead => {
      const rect = element.getBoundingClientRect();
      return {
        left: roundValue(rect.left),
        top: roundValue(rect.top),
        right: roundValue(rect.right),
        bottom: roundValue(rect.bottom),
        width: roundValue(rect.width),
        height: roundValue(rect.height),
      };
    };
    const required = (selector: string): Element => {
      const element = document.querySelector(selector);
      if (element === null) throw new Error(`missing ${selector}`);
      return element;
    };
    const header = required('[data-testid="spectator-header"]');
    const field = required('[data-area="field"]');
    const headerChildren = [
      ...header.querySelectorAll<HTMLElement>(
        ':scope > .turnBlock, :scope > a, :scope > [data-testid="spectator-focus"], :scope > [aria-label="Score"]',
      ),
    ]
      .filter((element) => element.checkVisibility({ checkVisibilityCSS: true }))
      .map((element) => ({
        name:
          element.dataset.testid ??
          element.getAttribute("aria-label") ??
          element.className ??
          element.tagName,
        box: boxOf(element),
      }));
    return {
      header: boxOf(header),
      panel: boxOf(required('[data-area="panel"]')),
      noticeRail: boxOf(required('[data-testid="watch-notice-rail"]')),
      notice: (() => {
        const element = document.querySelector('[data-testid="watch-presence-p2"]');
        return element === null ? null : boxOf(element);
      })(),
      headerChildren,
      field: boxOf(field),
      boardScale: getComputedStyle(field).getPropertyValue("--board-scale").trim(),
      opponentPlate: boxOf(required('[data-testid="player-plate-opponent"]')),
      opponentClock: (() => {
        const element = document.querySelector(
          '[data-testid="player-plate-opponent"] [data-testid="player-clock"]',
        );
        return element === null ? null : boxOf(element);
      })(),
      opponentTrack: boxOf(required('[data-testid="score-track-opponent"]')),
    };
  });
}

test("spectator header stays inside the panel and mobile plates distinguish the seats (#1276)", async ({
  browser,
}, testInfo) => {
  test.setTimeout(300_000);
  let contextA: BrowserContext | null = null;
  let contextB: BrowserContext | null = null;
  let contextC: BrowserContext | null = null;
  try {
    contextA = await newContext(browser, { width: 1440, height: 900 });
    contextB = await newContext(browser, { width: 1440, height: 900 });
    contextC = await newContext(browser, { width: 1440, height: 900 });
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();
    const pageC = await contextC.newPage();

    await pageA.goto(`/online?seed=${SEED}`);
    await openPrivateRoom(pageA);
    await pageA.getByTestId("online-create-name").fill(LONG_NAME_A);
    await pageA.getByTestId("online-create").click();
    await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    await expect(pageA.getByTestId("online-lobby")).toBeVisible();
    const code = ((await pageA.getByTestId("online-room-code").textContent()) ?? "").trim();

    await pageB.goto(`/online?seed=${SEED}`);
    await openPrivateRoom(pageB);
    await pageB.getByTestId("online-join-name").fill(LONG_NAME_B);
    await pageB.getByTestId("online-join-code").fill(code);
    await pageB.getByTestId("online-join").click();
    await expect(pageB).toHaveURL(new RegExp(`/online/room/${code}$`));
    await expect(pageB.getByTestId("online-lobby")).toBeVisible();

    await selectLobbyDeck(pageA, "starter:annie");
    await selectLobbyDeck(pageB, "starter:garen");

    await pageC.goto(`/online/watch/${code}`);
    await expect(pageC.getByTestId("online-watch-lobby")).toBeVisible();

    await pageA.getByTestId("online-ready").click();
    await pageB.getByTestId("online-ready").click();
    await expect(pageA.getByTestId("match-table")).toBeVisible();
    await expect(pageB.getByTestId("match-table")).toBeVisible();
    await expect(pageC.getByTestId("spectator-table")).toBeVisible({ timeout: 15_000 });
    await passSetup(
      [
        { page: pageA, toss: "first" },
        { page: pageB, toss: "second" },
      ],
      { steps: 120 },
    );
    await expect(pageA.getByTestId("match-table")).toHaveAttribute("data-status", "playing");
    await expect(pageB.getByTestId("match-table")).toHaveAttribute("data-status", "playing");
    await expect(pageC.getByTestId("spectator-table")).toBeVisible();
    await expect(pageC.getByTestId("player-plate-you").getByTestId("player-clock")).toBeVisible();

    const baselineField = new Map<
      string,
      { readonly field: BoxRead; readonly boardScale: string }
    >();
    for (const viewport of DESKTOP_VIEWPORTS) {
      await pageC.setViewportSize({ width: viewport.width, height: viewport.height });
      await pageC.waitForTimeout(100);
      const metrics = await readDesktop(pageC);
      baselineField.set(viewport.name, {
        field: metrics.field,
        boardScale: metrics.boardScale,
      });
    }

    await contextB.close();
    contextB = null;
    await expect(pageC.getByTestId("watch-presence-p2")).toBeVisible({ timeout: 10_000 });
    await expect(pageC.getByTestId("player-plate-you").getByTestId("player-clock")).toBeVisible();
    await expect(
      pageC.getByTestId("player-plate-opponent").getByTestId("player-clock"),
    ).toBeVisible();
    await pageC.waitForTimeout(250);

    for (const viewport of DESKTOP_VIEWPORTS) {
      for (const theme of THEMES) {
        const at = `spectator desktop ${viewport.name} ${theme}`;
        await pageC.setViewportSize({ width: viewport.width, height: viewport.height });
        await setTheme(pageC, theme);
        await pageC.waitForTimeout(180);
        await expectNoScroll(pageC, at);
        const metrics = await readDesktop(pageC);
        expect(metrics.notice, `${at}: notice present`).not.toBeNull();
        expect(metrics.notice!.width, `${at}: notice visible`).toBeGreaterThan(0);
        expect(
          inside(metrics.header, metrics.panel),
          `${at}: header inside panel ${JSON.stringify({ header: metrics.header, panel: metrics.panel })}`,
        ).toBe(true);
        expect(
          overlaps(metrics.header, metrics.notice!),
          `${at}: header covers the disconnect notice`,
        ).toBe(false);
        expect(
          overlaps(metrics.header, metrics.noticeRail),
          `${at}: header covers the notice rail`,
        ).toBe(false);
        expect(metrics.headerChildren.length, `${at}: header children`).toBeGreaterThan(0);
        for (const child of metrics.headerChildren) {
          expect(
            inside(child.box, metrics.panel),
            `${at}: header child ${child.name} inside panel`,
          ).toBe(true);
          expect(
            overlaps(child.box, metrics.notice!),
            `${at}: header child ${child.name} covers the notice`,
          ).toBe(false);
        }
        const baseline = baselineField.get(viewport.name)!;
        expect(metrics.field, `${at}: field box unchanged by disconnect notice`).toEqual(
          baseline.field,
        );
        expect(metrics.boardScale, `${at}: board-scale unchanged`).toBe(baseline.boardScale);
        expect(metrics.boardScale.length, `${at}: board-scale measured`).toBeGreaterThan(0);
        expect(metrics.opponentClock, `${at}: Player 2 clock present`).not.toBeNull();
        expect(
          inside(metrics.opponentClock!, metrics.opponentPlate),
          `${at}: Player 2 clock inside the plate`,
        ).toBe(true);
        expect(
          overlaps(metrics.opponentClock!, metrics.opponentTrack),
          `${at}: score track over the Player 2 clock`,
        ).toBe(false);
        expect(
          overlaps(metrics.opponentPlate, metrics.opponentTrack),
          `${at}: score track over the Player 2 plate`,
        ).toBe(false);
        await testInfo.attach(`watch-1276-desktop-${viewport.name}-${theme}`, {
          body: await pageC.screenshot(),
          contentType: "image/png",
        });
      }
    }

    for (const viewport of MOBILE_VIEWPORTS) {
      for (const theme of THEMES) {
        const at = `spectator mobile ${viewport.name} ${theme}`;
        await pageC.setViewportSize({ width: viewport.width, height: viewport.height });
        await setTheme(pageC, theme);
        await pageC.waitForTimeout(180);
        await expectNoScroll(pageC, at);
        const plates = await readPlates(pageC);
        expectPlatesHealthy(plates, at);
        const you = plates.find((plate) => plate.side === "you")!;
        const opponent = plates.find((plate) => plate.side === "opponent")!;
        expect(you.nameText, `${at}: player 1 name`).toBe("Player 1");
        expect(opponent.nameText, `${at}: player 2 name`).toBe("Player 2");
        expect(you.nameClipped, `${at}: Player 1 clipped`).toBe(false);
        expect(opponent.nameClipped, `${at}: Player 2 clipped`).toBe(false);
        expect(you.visibleName, `${at}: visible Player 1`).toBe("Player 1");
        expect(opponent.visibleName, `${at}: visible Player 2`).toBe("Player 2");
        expect(you.spectator, `${at}: spectator plate marker`).toBe("true");
        expect(opponent.spectator, `${at}: spectator plate marker`).toBe("true");
        await testInfo.attach(`watch-1276-mobile-${viewport.name}-${theme}`, {
          body: await pageC.screenshot(),
          contentType: "image/png",
        });
      }
    }

    // Player plates keep LTR: a long name is clipped at the end, not the start.
    await pageC.goto(
      `/dev/table?scenario=main-phase&you=${encodeURIComponent(LONG_PREFIX_A)}&opponent=${encodeURIComponent(LONG_PREFIX_B)}&clock=10:00`,
    );
    await expect(pageC.getByTestId("player-plate-you")).toBeVisible();
    for (const viewport of MOBILE_VIEWPORTS) {
      const at = `long names ${viewport.name}`;
      await pageC.setViewportSize({ width: viewport.width, height: viewport.height });
      await pageC.waitForTimeout(100);
      await expectNoScroll(pageC, at);
      const plates = await readPlates(pageC);
      expectPlatesHealthy(plates, at, false);
      const you = plates.find((plate) => plate.side === "you")!;
      const opponent = plates.find((plate) => plate.side === "opponent")!;
      expect(you.nameClipped, `${at}: long name clips`).toBe(true);
      expect(opponent.nameClipped, `${at}: long name clips`).toBe(true);
      for (const plate of [you, opponent]) {
        expect(plate.spectator, `${at} ${plate.side}: not a spectator plate`).toBeNull();
        expect(plate.direction, `${at} ${plate.side}: LTR name`).toBe("ltr");
        expect(plate.visibleName.length, `${at} ${plate.side}: visible prefix`).toBeGreaterThan(0);
        expect(
          plate.nameText.startsWith(plate.visibleName),
          `${at} ${plate.side}: long name clips at the end`,
        ).toBe(true);
      }
      await testInfo.attach(`watch-1276-long-${viewport.name}`, {
        body: await pageC.screenshot(),
        contentType: "image/png",
      });
    }
  } finally {
    await contextC?.close().catch(() => undefined);
    await contextA?.close().catch(() => undefined);
    await contextB?.close().catch(() => undefined);
  }
});
