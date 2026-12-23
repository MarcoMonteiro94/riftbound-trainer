/**
 * E2E online do #1163: o painel Decision fica no centro do viewport em todos os
 * viewports/temas, os alvos do board continuam visíveis e clicáveis (Minimize
 * claro) e a faixa superior artificial do board some sem cobrir placa/relógio.
 * Sala real, seed 7, Annie × Garen; joga Traveling Merchant da mão (sem estado
 * injetado).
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
  selectLobbyDeck,
  createRoom,
} from "./fixture";
import { passSetup } from "./setup";

let fixture: OnlineFixture;

test.beforeAll(async () => {
  fixture = await startOnlineFixture({
    env: { ONLINE_ACTION_TIMEOUT_MS: "600000", ONLINE_DISCONNECT_GRACE_MS: "30000" },
  });
});

test.afterAll(async () => {
  await fixture?.stop();
});

test.use({ video: "on-first-retry", trace: "on-first-retry", screenshot: "only-on-failure" });

const SEED = 7;
const VIEWPORTS = [
  { name: "desktop-1440x900", width: 1440, height: 900, mobile: false },
  { name: "mobile-390x844", width: 390, height: 844, mobile: true },
  { name: "mobile-360x740", width: 360, height: 740, mobile: true },
  { name: "landscape-844x390", width: 844, height: 390, mobile: true },
] as const;
const THEMES = ["dark", "light"] as const;

const visible = (locator: Locator) => locator.isVisible().catch(() => false);

async function newContext(
  browser: Browser,
  viewport: { width: number; height: number },
  mobile = false,
): Promise<BrowserContext> {
  const context = await newAuthedContext(browser, {
    viewport,
    ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}),
  });
  await context.addInitScript(
    ({ wsUrl }) => {
      (window as unknown as { __RIFTBOUND_ONLINE_WS_URL__?: string }).__RIFTBOUND_ONLINE_WS_URL__ =
        wsUrl;
    },
    { wsUrl: fixture.wsUrl },
  );
  return context;
}

async function openRoom(page: Page): Promise<string> {
  await page.goto(`/online?seed=${SEED}`);
  await createRoom(page, { name: "Ana" });
  await expect(page.getByTestId("online-lobby")).toBeVisible();
  return ((await page.getByTestId("online-room-code").textContent()) ?? "").trim();
}

const handCard = (page: Page, name: string) =>
  page
    .getByRole("list", { name: "Cards in your hand" })
    .getByRole("button", { name: new RegExp(`^Select ${name},`) })
    .first();

async function playCardFromHand(page: Page, name: string): Promise<void> {
  const card = handCard(page, name);
  await expect(card).toBeEnabled();
  await card.click();
  await page.waitForTimeout(200);
  const confirm = page.getByRole("button", { name: "Confirm play" });
  if ((await visible(confirm)) && (await confirm.isEnabled().catch(() => false))) {
    await confirm.click();
    return;
  }
  const autoPay = page.getByRole("button", { name: `Auto pay for ${name}` });
  if (await visible(autoPay)) await autoPay.click();
}

async function setTheme(page: Page, theme: (typeof THEMES)[number]): Promise<void> {
  await page.evaluate((next) => {
    document.documentElement.setAttribute("data-theme", next);
  }, theme);
  await page.waitForTimeout(40);
}

interface LayoutMetrics {
  readonly viewport: { readonly width: number; readonly height: number };
  readonly field: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  };
  readonly dialog: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    readonly right: number;
    readonly bottom: number;
  };
  readonly placement: string;
  readonly targetBar: string;
  readonly passthrough: boolean;
  readonly headingFocused: boolean;
  readonly mainInert: boolean;
  readonly fieldInert: boolean;
  readonly scroll: { readonly width: number; readonly height: number };
  readonly controls: readonly {
    readonly name: string;
    readonly width: number;
    readonly height: number;
    readonly inside: boolean;
    readonly hit: boolean;
  }[];
  readonly targets: readonly {
    readonly label: string;
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    readonly right: number;
    readonly bottom: number;
    readonly hitSelf: boolean;
  }[];
}

async function readDecision(page: Page): Promise<LayoutMetrics> {
  return page.evaluate(() => {
    const round = (value: number) => Math.round(value * 10) / 10;
    const dialog = document.querySelector<HTMLElement>('[data-testid="decision"]')!;
    const rect = dialog.getBoundingClientRect();
    const main = document.querySelector<HTMLElement>('[data-testid="match-table"]')!;
    const field = main.querySelector<HTMLElement>('[data-area="field"]')!;
    const fieldRect = field.getBoundingClientRect();
    const controls = [...dialog.querySelectorAll<HTMLElement>("button, input")].filter(
      (element) =>
        element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
        !(element as HTMLButtonElement).disabled,
    );
    return {
      viewport: { width: window.innerWidth, height: window.innerHeight },
      field: {
        x: round(fieldRect.x),
        y: round(fieldRect.y),
        width: round(fieldRect.width),
        height: round(fieldRect.height),
      },
      dialog: {
        x: round(rect.x),
        y: round(rect.y),
        width: round(rect.width),
        height: round(rect.height),
        right: round(rect.right),
        bottom: round(rect.bottom),
      },
      placement: dialog.dataset.placement ?? "",
      targetBar: dialog.dataset.targetBar ?? "",
      passthrough: dialog.dataset.passthrough === "true",
      headingFocused: document.activeElement === dialog.querySelector("h2"),
      mainInert: main.hasAttribute("inert"),
      fieldInert: field.closest("[inert]") !== null,
      scroll: {
        width: document.documentElement.scrollWidth,
        height: document.documentElement.scrollHeight,
      },
      controls: controls.map((element) => {
        const box = element.getBoundingClientRect();
        const hit = document.elementFromPoint(
          Math.min(window.innerWidth - 1, box.x + box.width / 2),
          Math.min(window.innerHeight - 1, box.y + box.height / 2),
        );
        return {
          name:
            element.getAttribute("aria-label") ??
            element.textContent?.replace(/\s+/g, " ").trim() ??
            "",
          width: round(box.width),
          height: round(box.height),
          inside:
            box.left >= -1 &&
            box.top >= -1 &&
            box.right <= window.innerWidth + 1 &&
            box.bottom <= window.innerHeight + 1,
          hit: hit !== null && (hit === element || element.contains(hit)),
        };
      }),
      targets: [...document.querySelectorAll<HTMLElement>("[data-pick-id]")].map((element) => {
        const box = element.getBoundingClientRect();
        const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        return {
          label: element.getAttribute("aria-label") ?? "",
          x: round(box.x),
          y: round(box.y),
          width: round(box.width),
          height: round(box.height),
          right: round(box.right),
          bottom: round(box.bottom),
          hitSelf: hit !== null && (hit === element || element.contains(hit)),
        };
      }),
    };
  });
}

async function readTopLayout(
  page: Page,
  mobile: boolean,
): Promise<{
  readonly header: { x: number; y: number; width: number; height: number; bottom: number };
  readonly field: { x: number; y: number; width: number; height: number; bottom: number };
  readonly board: { x: number; y: number; width: number; height: number; bottom: number };
  readonly panel: { x: number; y: number; width: number; height: number; bottom: number };
  readonly plate: {
    x: number;
    y: number;
    width: number;
    height: number;
    bottom: number;
    right: number;
  };
  readonly clock: { x: number; y: number; width: number; height: number } | null;
  readonly scroll: { width: number; height: number };
}> {
  const metrics = await page.evaluate(() => {
    const round = (value: number) => Math.round(value * 10) / 10;
    const box = (selector: string) => {
      const element = document.querySelector<HTMLElement>(selector);
      if (element === null) return null;
      const rect = element.getBoundingClientRect();
      return {
        x: round(rect.x),
        y: round(rect.y),
        width: round(rect.width),
        height: round(rect.height),
        right: round(rect.right),
        bottom: round(rect.bottom),
      };
    };
    const clock = box('[data-testid="player-clock"]');
    return {
      header: box('[data-testid="match-header"]'),
      field: box('[data-area="field"]'),
      board: box('[data-testid="table"]'),
      panel: box('[data-area="panel"]'),
      plate: box('[data-testid="player-plate-opponent"]'),
      clock:
        clock === null
          ? null
          : { x: clock.x, y: clock.y, width: clock.width, height: clock.height },
      scroll: {
        width: document.documentElement.scrollWidth,
        height: document.documentElement.scrollHeight,
      },
    };
  });
  void mobile;
  if (
    metrics.header === null ||
    metrics.field === null ||
    metrics.board === null ||
    metrics.panel === null ||
    metrics.plate === null
  ) {
    throw new Error("table layout missing");
  }
  return {
    header: metrics.header,
    field: metrics.field,
    board: metrics.board,
    panel: metrics.panel,
    plate: metrics.plate,
    clock: metrics.clock,
    scroll: metrics.scroll,
  };
}

function intersectionArea(
  a: { readonly x: number; readonly y: number; readonly right: number; readonly bottom: number },
  b: { readonly x: number; readonly y: number; readonly right: number; readonly bottom: number },
): number {
  const width = Math.min(a.right, b.right) - Math.max(a.x, b.x);
  const height = Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y);
  return width > 0 && height > 0 ? width * height : 0;
}

test("online decision stays centred, targets stay clickable and the top strip is gone", async ({
  browser,
}, testInfo) => {
  test.setTimeout(300_000);
  const contextA = await newContext(browser, { width: 1440, height: 900 });
  const contextB = await newContext(browser, { width: 1440, height: 900 });
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  try {
    const code = await openRoom(pageA);
    await pageB.goto(`/online/room/${code}`);
    await expect(pageB.getByTestId("online-lobby")).toBeVisible();
    await selectLobbyDeck(pageA, "starter:annie");
    await selectLobbyDeck(pageB, "starter:garen");
    await pageA.getByTestId("online-ready").click();
    await pageB.getByTestId("online-ready").click();
    await expect(pageA.getByTestId("match-table")).toBeVisible();
    await expect(pageB.getByTestId("match-table")).toBeVisible();
    await passSetup(
      [
        { page: pageA, toss: "prefer-first" },
        { page: pageB, toss: "prefer-second" },
      ],
      { steps: 160 },
    );

    // #1163 item 2: on desktop the board and side panel start at the top edge
    // (body padding 4px), not behind a reserved notice strip.
    const desktopTop = await readTopLayout(pageA, false);
    expect(desktopTop.board.y, "desktop board top gap").toBeLessThanOrEqual(6);
    expect(desktopTop.field.y, "desktop field top gap").toBeLessThanOrEqual(6);
    expect(desktopTop.panel.y, "desktop panel top gap").toBeLessThanOrEqual(6);
    expect(desktopTop.header.y, "desktop header top gap").toBeLessThanOrEqual(6);
    expect(desktopTop.plate.y, "desktop opponent plate top gap").toBeLessThanOrEqual(12);
    expect(desktopTop.plate.right, "plate clear of sidebar").toBeLessThanOrEqual(
      desktopTop.panel.x + 1,
    );
    expect(desktopTop.clock, "clock visible").not.toBeNull();
    expect(desktopTop.clock!.y + desktopTop.clock!.height).toBeLessThanOrEqual(900);
    expect(desktopTop.scroll.width, "desktop no horizontal scroll").toBeLessThanOrEqual(1440);
    expect(desktopTop.scroll.height, "desktop no vertical scroll").toBeLessThanOrEqual(900);

    // Real play: Traveling Merchant from the hand, then resolve the Chain to
    // reach Annie's "ready up to 2 runes" chooseObjects decision on the board.
    await playCardFromHand(pageA, "Traveling Merchant");
    await expect(pageB.getByRole("region", { name: "Ana's Base" })).toContainText(
      "Traveling Merchant",
    );
    await pageA.getByTestId("chain-action").click();
    await expect(pageA.getByTestId("decision")).toContainText(
      "Annie - Dark Child: ready up to 2 runes",
    );
    await pageA.getByTestId("decision").evaluate(async (element) => {
      await Promise.all(element.getAnimations().map((animation) => animation.finished));
    });

    for (const viewport of VIEWPORTS) {
      await pageA.setViewportSize({ width: viewport.width, height: viewport.height });
      await pageB.setViewportSize({ width: viewport.width, height: viewport.height });
      await pageA.waitForTimeout(180);

      // Mobile layouts keep the board immediately under the header, never an
      // empty top strip either.
      const top = await readTopLayout(pageA, viewport.mobile);
      if (viewport.width < 900) {
        expect(
          Math.abs(top.field.y - top.header.bottom),
          `${viewport.name}: field starts under the header`,
        ).toBeLessThanOrEqual(2);
      }
      expect(top.scroll.height, `${viewport.name}: no page scroll`).toBeLessThanOrEqual(
        viewport.height,
      );
      expect(top.scroll.width, `${viewport.name}: no page horizontal scroll`).toBeLessThanOrEqual(
        viewport.width,
      );

      for (const theme of THEMES) {
        await setTheme(pageA, theme);
        await pageA.waitForTimeout(120);
        const metrics = await readDecision(pageA);
        const label = `${viewport.name} ${theme}`;
        const landscape = viewport.name === "landscape-844x390";
        expect(metrics.targetBar, `${label}: bar opposite the runes`).toBe("top");
        if (!landscape) {
          expect(metrics.placement, `${label}: centered placement`).toBe("center");
        }
        expect(metrics.passthrough, `${label}: board stays live`).toBe(true);
        expect(metrics.mainInert, `${label}: main not inert`).toBe(false);
        expect(metrics.fieldInert, `${label}: field live`).toBe(false);
        expect(metrics.headingFocused, `${label}: heading focused`).toBe(true);
        const centreX = metrics.dialog.x + metrics.dialog.width / 2;
        const centreY = metrics.dialog.y + metrics.dialog.height / 2;
        const desktopBoard = viewport.width >= 900 && viewport.height > 500;
        const expectedX = desktopBoard
          ? metrics.field.x + metrics.field.width / 2
          : viewport.width / 2;
        const expectedY = desktopBoard
          ? metrics.field.y + metrics.field.height / 2
          : viewport.height / 2;
        if (landscape) {
          // #1309: the bar goes to the top, opposite the runes, clear of the rail.
          expect(metrics.dialog.y, `${label}: anchored at the top`).toBeLessThanOrEqual(1);
          expect(metrics.dialog.x, `${label}: left edge`).toBeGreaterThanOrEqual(-1);
          expect(metrics.dialog.right, `${label}: right clear of the rail`).toBeLessThanOrEqual(
            viewport.width - 44 + 1,
          );
        } else {
          expect(Math.abs(centreX - expectedX), `${label}: centered x`).toBeLessThanOrEqual(2);
          expect(Math.abs(centreY - expectedY), `${label}: centered y`).toBeLessThanOrEqual(2);
        }
        expect(metrics.dialog.x, `${label}: left inside viewport`).toBeGreaterThanOrEqual(-1);
        expect(metrics.dialog.y, `${label}: top inside viewport`).toBeGreaterThanOrEqual(-1);
        expect(metrics.dialog.right, `${label}: right inside viewport`).toBeLessThanOrEqual(
          viewport.width + 1,
        );
        expect(metrics.dialog.bottom, `${label}: bottom inside viewport`).toBeLessThanOrEqual(
          viewport.height + 1,
        );
        expect(metrics.scroll.width, `${label}: no horizontal scroll`).toBeLessThanOrEqual(
          viewport.width,
        );
        expect(metrics.scroll.height, `${label}: no vertical scroll`).toBeLessThanOrEqual(
          viewport.height,
        );
        expect(metrics.controls.length, `${label}: controls present`).toBeGreaterThan(0);
        for (const control of metrics.controls) {
          expect(control.width, `${label}: ${control.name} width`).toBeGreaterThanOrEqual(43.5);
          expect(control.height, `${label}: ${control.name} height`).toBeGreaterThanOrEqual(43.5);
          expect(control.inside, `${label}: ${control.name} inside viewport`).toBe(true);
          expect(control.hit, `${label}: ${control.name} hit-testable`).toBe(true);
        }
        expect(metrics.targets.length, `${label}: board targets`).toBeGreaterThan(0);
        for (const target of metrics.targets) {
          expect(
            intersectionArea(metrics.dialog, target),
            `${label}: dialog does not cover ${target.label}`,
          ).toBe(0);
          expect(target.hitSelf, `${label}: ${target.label} clickable`).toBe(true);
          expect(target.width, `${label}: ${target.label} width`).toBeGreaterThanOrEqual(40);
          expect(target.height, `${label}: ${target.label} height`).toBeGreaterThanOrEqual(40);
        }
        await testInfo.attach(`i1163-${viewport.name}-${theme}`, {
          body: await pageA.screenshot(),
          contentType: "image/png",
        });
      }

      // Minimize works in every viewport: the compact bar carries the decision
      // title and timer, leaves the hand/targets uncovered and clickable, and
      // restores the centred dialog.
      const dialog = pageA.getByTestId("decision");
      const minimize = dialog.getByTestId("decision-minimize");
      await expect(minimize).toHaveAttribute("aria-label", "Minimize decision");
      await expect(minimize).toHaveAttribute("aria-expanded", "true");
      await minimize.click();
      await expect(dialog).toHaveCount(0);
      const reopen = pageA.getByTestId("decision-reopen");
      await expect(reopen).toBeVisible();
      await expect(reopen).toBeFocused();
      await expect(reopen).toHaveAttribute("aria-label", /^Show decision: /);
      await expect(reopen).toHaveAttribute("aria-label", /Ready up to 2 runes/);
      await expect(reopen).toHaveAttribute("aria-expanded", "false");
      await expect(reopen).toContainText("Annie - Dark Child");
      await expect(reopen).toContainText("Ready up to 2 runes");
      await expect(reopen).not.toContainText("Annie - Dark Child: ready");
      await expect(reopen).toContainText("Show");
      await expect(reopen.getByTestId("decision-reopen-timer")).toHaveText(/^\d+:\d+$/);
      const bar = await pageA.evaluate(() => {
        const round = (value: number) => Math.round(value * 10) / 10;
        const box = (element: Element) => {
          const rect = element.getBoundingClientRect();
          return {
            x: round(rect.x),
            y: round(rect.y),
            width: round(rect.width),
            height: round(rect.height),
            right: round(rect.right),
            bottom: round(rect.bottom),
          };
        };
        const reopenElement = document.querySelector<HTMLElement>(
          '[data-testid="decision-reopen"]',
        )!;
        const reopenBox = box(reopenElement);
        const hit = document.elementFromPoint(
          reopenBox.x + reopenBox.width / 2,
          reopenBox.y + reopenBox.height / 2,
        );
        const handElement = document.querySelector<HTMLElement>('[data-area="hand"]');
        const hand = handElement === null ? null : box(handElement);
        const targets = [...document.querySelectorAll<HTMLElement>("[data-pick-id]")].map(
          (element) => {
            const target = box(element);
            const targetHit = document.elementFromPoint(
              target.x + target.width / 2,
              target.y + target.height / 2,
            );
            return {
              label: element.getAttribute("aria-label") ?? "",
              ...target,
              hitSelf: targetHit !== null && (targetHit === element || element.contains(targetHit)),
            };
          },
        );
        return {
          viewport: { width: window.innerWidth, height: window.innerHeight },
          reopen: reopenBox,
          hitSelf: hit !== null && (hit === reopenElement || reopenElement.contains(hit)),
          hand,
          targets,
        };
      });
      expect(bar.reopen.width, `${viewport.name} minimized: width`).toBeGreaterThanOrEqual(44);
      expect(bar.reopen.height, `${viewport.name} minimized: height`).toBeGreaterThanOrEqual(44);
      expect(bar.reopen.x, `${viewport.name} minimized: left`).toBeGreaterThanOrEqual(-1);
      expect(bar.reopen.y, `${viewport.name} minimized: top`).toBeGreaterThanOrEqual(-1);
      expect(bar.reopen.right, `${viewport.name} minimized: right`).toBeLessThanOrEqual(
        bar.viewport.width + 1,
      );
      expect(bar.reopen.bottom, `${viewport.name} minimized: bottom`).toBeLessThanOrEqual(
        bar.viewport.height + 1,
      );
      expect(bar.hitSelf, `${viewport.name} minimized: bar hit-testable`).toBe(true);
      expect(bar.hand, `${viewport.name} minimized: hand exists`).not.toBeNull();
      expect(
        intersectionArea(bar.reopen, bar.hand!),
        `${viewport.name} minimized: bar does not cover the hand`,
      ).toBe(0);
      for (const target of bar.targets) {
        expect(
          intersectionArea(bar.reopen, target),
          `${viewport.name} minimized: bar does not cover ${target.label}`,
        ).toBe(0);
        expect(target.hitSelf, `${viewport.name} minimized: ${target.label} clickable`).toBe(true);
      }
      await reopen.click();
      await expect(dialog).toBeVisible();
      await dialog.evaluate(async (element) => {
        await Promise.all(element.getAnimations().map((animation) => animation.finished));
      });
      const restored = await readDecision(pageA);
      const restoredDesktop = viewport.width >= 900 && viewport.height > 500;
      const restoredX = restoredDesktop
        ? restored.field.x + restored.field.width / 2
        : viewport.width / 2;
      const restoredY = restoredDesktop
        ? restored.field.y + restored.field.height / 2
        : viewport.height / 2;
      if (viewport.name === "landscape-844x390") {
        expect(restored.targetBar, `${viewport.name} restored: target bar`).toBe("top");
        expect(restored.dialog.y, `${viewport.name} restored: anchored top`).toBeLessThanOrEqual(1);
      } else {
        expect(
          Math.abs(restored.dialog.x + restored.dialog.width / 2 - restoredX),
          `${viewport.name} restored: centered x`,
        ).toBeLessThanOrEqual(2);
        expect(
          Math.abs(restored.dialog.y + restored.dialog.height / 2 - restoredY),
          `${viewport.name} restored: centered y`,
        ).toBeLessThanOrEqual(2);
      }
    }

    // Minimize is the clear escape hatch for board targets: it restores the
    // table, lets the target answer, then reopens the centred dialog.
    await pageA.setViewportSize({ width: 1440, height: 900 });
    await setTheme(pageA, "dark");
    await pageA.waitForTimeout(120);
    const dialog = pageA.getByTestId("decision");
    const minimize = dialog.getByTestId("decision-minimize");
    await expect(minimize).toBeVisible();
    await expect(minimize).toHaveText("Minimize");
    await expect(minimize).toHaveAttribute("aria-label", "Minimize decision");
    await expect(minimize).toHaveAttribute("aria-expanded", "true");
    const minimizeBox = await minimize.boundingBox();
    expect(minimizeBox!.width).toBeGreaterThanOrEqual(44);
    expect(minimizeBox!.height).toBeGreaterThanOrEqual(44);
    await minimize.click();
    await expect(dialog).toHaveCount(0);
    await expect(pageA.getByTestId("match-table")).not.toHaveAttribute("inert", "");
    const reopen = pageA.getByTestId("decision-reopen");
    await expect(reopen).toBeVisible();
    await expect(reopen).toBeFocused();
    await expect(reopen).toHaveAttribute("aria-label", /^Show decision: /);
    await expect(reopen).toHaveAttribute("aria-label", /Ready up to 2 runes/);
    await expect(reopen).toHaveAttribute("aria-expanded", "false");
    await expect(reopen).toContainText("Annie - Dark Child");
    await expect(reopen).toContainText("Ready up to 2 runes");
    await expect(reopen).not.toContainText("Annie - Dark Child: ready");
    await expect(reopen).toContainText("Show");
    await expect(reopen.getByTestId("decision-reopen-timer")).toHaveText(/^\d+:\d+$/);
    const reopenBox = await reopen.boundingBox();
    expect(reopenBox!.width).toBeGreaterThanOrEqual(44);
    expect(reopenBox!.height).toBeGreaterThanOrEqual(44);
    expect(
      await reopen.evaluate((element) => {
        const box = element.getBoundingClientRect();
        const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        return hit !== null && (hit === element || element.contains(hit));
      }),
      "reopen pill hit-testable",
    ).toBe(true);
    const rune = pageA.getByRole("button", { name: /^Choose (Fury|Chaos) Rune/ }).first();
    const runeBox = await rune.boundingBox();
    expect(runeBox, "rune target while minimized").not.toBeNull();
    expect(
      await rune.evaluate((element) => {
        const box = element.getBoundingClientRect();
        const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        return hit !== null && (hit === element || element.contains(hit));
      }),
      "rune target hit-testable while minimized",
    ).toBe(true);
    await pageA.mouse.click(runeBox!.x + runeBox!.width / 2, runeBox!.y + runeBox!.height / 2);
    await reopen.click();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByTestId("objects-counter")).toHaveText("1 of up to 2 chosen");
    await dialog.evaluate(async (element) => {
      await Promise.all(element.getAnimations().map((animation) => animation.finished));
    });
    const reopened = await readDecision(pageA);
    expect(
      Math.abs(
        reopened.dialog.x +
          reopened.dialog.width / 2 -
          (reopened.field.x + reopened.field.width / 2),
      ),
      "reopened dialog centered x",
    ).toBeLessThanOrEqual(2);
    expect(
      Math.abs(
        reopened.dialog.y +
          reopened.dialog.height / 2 -
          (reopened.field.y + reopened.field.height / 2),
      ),
      "reopened dialog centered y",
    ).toBeLessThanOrEqual(2);
    await dialog.getByRole("button", { name: "Confirm", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(pageA.getByTestId("match-table")).not.toHaveAttribute("inert", "");
    await expect(pageA.getByTestId("chain-action")).toHaveText("Resolve");
  } finally {
    for (const context of [contextA, contextB]) {
      await context.close().catch(() => undefined);
    }
  }
});
