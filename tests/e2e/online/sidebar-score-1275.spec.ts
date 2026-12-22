/**
 * E2E #1275: em partida online no desktop (1440x900 e 1280x720, dark e light),
 * um nome longo no placar do painel lateral não empurra o "First to 8" para
 * fora do painel: o nome encurta com reticências e segue completo no nome
 * acessível. Vale para os dois assentos (cada um vê o nome longo do oponente)
 * e para quem assiste; no celular o cabeçalho continua o mesmo (nomes ocultos).
 */

import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import {
  newAuthedContext,
  openPrivateRoom,
  startOnlineFixture,
  type OnlineFixture,
} from "./fixture";
import { passSetup } from "./setup";
import { OVERLAY_THEMES, setOverlayTheme } from "../support/overlay-matrix";

const SEED = 7;
const P1_NAME = "Bartholomew Maximilian";
const P2_NAME = "Alexandria Montgomery";

const DESKTOP_SHAPES = [
  { name: "1440x900", width: 1440, height: 900 },
  { name: "1280x720", width: 1280, height: 720 },
] as const;

const MOBILE_SHAPE = { name: "390x844", width: 390, height: 844 } as const;

let fixture: OnlineFixture;

test.beforeAll(async () => {
  fixture = await startOnlineFixture({
    env: { ONLINE_ACTION_TIMEOUT_MS: "300000", ONLINE_DISCONNECT_GRACE_MS: "30000" },
  });
});

test.afterAll(async () => {
  await fixture.stop();
});

test.use({ video: "on-first-retry", trace: "on-first-retry", screenshot: "only-on-failure" });

interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly right: number;
  readonly bottom: number;
}

interface PartMetrics {
  readonly text: string;
  readonly box: Rect;
  readonly display: string;
  readonly overflow: string;
  readonly textOverflow: string;
  readonly whiteSpace: string;
  readonly scrollWidth: number;
  readonly clientWidth: number;
}

interface GroupMetrics {
  readonly ariaLabel: string | null;
  readonly text: string;
  readonly box: Rect;
  readonly parts: readonly PartMetrics[];
}

interface HeaderMetrics {
  readonly header: Rect;
  readonly panel: Rect | null;
  readonly score: Rect;
  readonly scoreOverflowX: number;
  readonly scoreScrollWidth: number;
  readonly scoreClientWidth: number;
  readonly children: readonly PartMetrics[];
  readonly groups: readonly GroupMetrics[];
}

async function openContext(
  browser: Browser,
  viewport: { width: number; height: number },
): Promise<BrowserContext> {
  return newAuthedContext(browser, { viewport });
}

async function headerMetrics(
  page: Page,
  testId: "match-header" | "spectator-header",
): Promise<HeaderMetrics> {
  return page.evaluate((selector) => {
    const round = (value: number) => Math.round(value * 10) / 10;
    const boxOf = (
      el: Element,
    ): { x: number; y: number; width: number; height: number; right: number; bottom: number } => {
      const r = el.getBoundingClientRect();
      return {
        x: round(r.x),
        y: round(r.y),
        width: round(r.width),
        height: round(r.height),
        right: round(r.right),
        bottom: round(r.bottom),
      };
    };
    const partOf = (el: HTMLElement) => {
      const style = getComputedStyle(el);
      return {
        text: (el.textContent ?? "").trim(),
        box: boxOf(el),
        display: style.display,
        overflow: style.overflow,
        textOverflow: style.textOverflow,
        whiteSpace: style.whiteSpace,
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
      };
    };
    const header = document.querySelector<HTMLElement>(`[data-testid="${selector}"]`);
    if (header === null) throw new Error(`${selector} missing`);
    const panel = document.querySelector<HTMLElement>('[data-area="panel"]');
    const score = header.querySelector<HTMLElement>('[aria-label="Score"]');
    if (score === null) throw new Error(`${selector}: Score missing`);
    const groups = [...score.querySelectorAll<HTMLElement>(':scope > [role="group"]')].map(
      (group) => ({
        ariaLabel: group.getAttribute("aria-label"),
        text: (group.textContent ?? "").trim(),
        box: boxOf(group),
        parts: [...group.querySelectorAll<HTMLElement>("span")].map(partOf),
      }),
    );
    return {
      header: boxOf(header),
      panel: panel === null ? null : boxOf(panel),
      score: boxOf(score),
      scoreOverflowX: score.scrollWidth - score.clientWidth,
      scoreScrollWidth: score.scrollWidth,
      scoreClientWidth: score.clientWidth,
      children: [...score.children].map((child) => partOf(child as HTMLElement)),
      groups,
    };
  }, testId);
}

function expectInsidePanel(metrics: HeaderMetrics, at: string, label: string): void {
  const { header, panel, score, children } = metrics;
  if (panel !== null) {
    expect(header.x, `${at} ${label}: header starts inside panel`).toBeGreaterThanOrEqual(
      panel.x - 1,
    );
    expect(header.right, `${at} ${label}: header ends inside panel`).toBeLessThanOrEqual(
      panel.right + 1,
    );
    expect(score.right, `${at} ${label}: score ends inside panel`).toBeLessThanOrEqual(
      panel.right + 0.5,
    );
    for (const child of children) {
      expect(child.box.right, `${at} ${label}: "${child.text}" inside panel`).toBeLessThanOrEqual(
        panel.right + 0.5,
      );
    }
  }
  expect(score.x, `${at} ${label}: score starts inside header`).toBeGreaterThanOrEqual(
    header.x - 0.5,
  );
  expect(score.right, `${at} ${label}: score ends inside header`).toBeLessThanOrEqual(
    header.right + 0.5,
  );
  expect(metrics.scoreOverflowX, `${at} ${label}: score text fits its box`).toBeLessThanOrEqual(1);
  for (const child of children) {
    expect(
      child.box.x,
      `${at} ${label}: "${child.text}" starts inside score`,
    ).toBeGreaterThanOrEqual(score.x - 0.5);
    expect(
      child.box.right,
      `${at} ${label}: "${child.text}" ends inside score`,
    ).toBeLessThanOrEqual(score.right - 0.5);
    expect(
      child.box.right,
      `${at} ${label}: "${child.text}" ends inside header`,
    ).toBeLessThanOrEqual(header.right + 0.5);
    expect(child.scrollWidth, `${at} ${label}: "${child.text}" not clipped`).toBeLessThanOrEqual(
      child.clientWidth + 1,
    );
  }
}

function expectLongNameGroup(
  metrics: HeaderMetrics,
  longName: string,
  at: string,
  label: string,
): void {
  const group = metrics.groups.find((entry) => entry.text.includes(longName));
  expect(group, `${at} ${label}: group with "${longName}"`).toBeDefined();
  expect(group!.ariaLabel, `${at} ${label}: accessible group name`).toContain(longName);
  expect([...group!.parts.map((part) => part.text)], `${at} ${label}: full name in DOM`).toContain(
    longName,
  );
  const name = group!.parts.find((part) => part.text === longName)!;
  expect(name.display, `${at} ${label}: long name is rendered`).not.toBe("none");
  expect(name.whiteSpace, `${at} ${label}: long name stays on one line`).toBe("nowrap");
  expect(name.overflow, `${at} ${label}: long name clips inside its box`).toBe("hidden");
  expect(name.textOverflow, `${at} ${label}: long name truncates with ellipsis`).toBe("ellipsis");
  expect(name.scrollWidth, `${at} ${label}: long name is actually truncated`).toBeGreaterThan(
    name.clientWidth + 1,
  );
  expect(name.box.right, `${at} ${label}: long name right inside score`).toBeLessThanOrEqual(
    metrics.score.right - 0.5,
  );
  expect(name.box.right, `${at} ${label}: long name right inside panel`).toBeLessThanOrEqual(
    (metrics.panel?.right ?? metrics.header.right) + 0.5,
  );
}

function expectVictoryInside(metrics: HeaderMetrics, at: string, label: string): void {
  const victory = metrics.children.find((child) => child.text === "First to 8");
  expect(victory, `${at} ${label}: "First to 8" visible`).toBeDefined();
  expect(victory!.box.width, `${at} ${label}: "First to 8" has width`).toBeGreaterThan(0);
  expect(victory!.scrollWidth, `${at} ${label}: "First to 8" not clipped`).toBeLessThanOrEqual(
    victory!.clientWidth + 1,
  );
  expect(victory!.box.right, `${at} ${label}: "First to 8" inside score`).toBeLessThanOrEqual(
    metrics.score.right - 0.5,
  );
  expect(victory!.box.right, `${at} ${label}: "First to 8" inside panel`).toBeLessThanOrEqual(
    (metrics.panel?.right ?? metrics.header.right) + 0.5,
  );
}

async function expectShortGroupsFit(
  metrics: HeaderMetrics,
  at: string,
  label: string,
  longNames: readonly string[],
): Promise<void> {
  for (const group of metrics.groups) {
    for (const part of group.parts) {
      if (part.text.length === 0 || longNames.includes(part.text)) continue;
      if (part.scrollWidth > part.clientWidth + 1) {
        throw new Error(`${at} ${label}: short part "${part.text}" truncated`);
      }
    }
  }
}

test("long names in the online side-panel scoreboard keep First to 8 inside the panel (#1275)", async ({
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const contextA = await openContext(browser, { width: 1440, height: 900 });
  const contextB = await openContext(browser, { width: 1440, height: 900 });
  const contextC = await openContext(browser, { width: 1440, height: 900 });
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  const pageC = await contextC.newPage();
  try {
    await pageA.goto(`/online?seed=${SEED}`);
    await openPrivateRoom(pageA);
    await pageA.getByTestId("online-create-name").fill(P1_NAME);
    await pageA.getByTestId("online-create").click();
    await expect(pageA).toHaveURL(/\/online\/room\/[A-Z2-9]{4,16}$/);
    const code = ((await pageA.getByTestId("online-room-code").textContent()) ?? "").trim();
    await expect(pageA.getByTestId("online-lobby")).toBeVisible();

    await pageB.goto(`/online?seed=${SEED}`);
    await expect(pageB.getByTestId("online-hub")).toBeVisible();
    await openPrivateRoom(pageB);
    await pageB.getByTestId("online-join-name").fill(P2_NAME);
    await pageB.getByTestId("online-join-code").fill(code);
    await pageB.getByTestId("online-join").click();
    await expect(pageB).toHaveURL(new RegExp(`/online/room/${code}$`));
    await expect(pageB.getByTestId("online-lobby")).toBeVisible();

    await pageA.getByTestId("online-ready").click();
    await pageB.getByTestId("online-ready").click();
    await expect(pageA.getByTestId("match-table")).toBeVisible();
    await expect(pageB.getByTestId("match-table")).toBeVisible();
    await passSetup([{ page: pageA }, { page: pageB }], { steps: 100 });
    await expect(pageA.getByTestId("match-header").getByText(/^Turn 1/)).toBeVisible();
    await expect(pageB.getByTestId("match-header").getByText(/^Turn 1/)).toBeVisible();

    await pageC.goto(`/online/watch/${code}`);
    await expect(pageC.getByTestId("spectator-table")).toBeVisible();
    const seq = await pageA.getByTestId("match-table").getAttribute("data-seq");
    await expect(pageC.getByTestId("online-watch")).toHaveAttribute("data-seq", seq!);

    // Accessible names stay complete even though the visible name is ellipsized.
    await expect(
      pageA.getByRole("group", { name: `${P2_NAME}: 0 of 8 points`, exact: true }),
    ).toBeVisible();
    await expect(
      pageB.getByRole("group", { name: `${P1_NAME}: 0 of 8 points`, exact: true }),
    ).toBeVisible();
    await expect(
      pageA.getByRole("group", { name: "You: 0 of 8 points", exact: true }),
    ).toBeVisible();
    await expect(
      pageB.getByRole("group", { name: "You: 0 of 8 points", exact: true }),
    ).toBeVisible();
    await expect(
      pageC.getByRole("group", { name: "Player 1: 0 of 8 points", exact: true }),
    ).toBeVisible();
    await expect(
      pageC.getByRole("group", { name: "Player 2: 0 of 8 points", exact: true }),
    ).toBeVisible();

    const pages = [
      { page: pageA, testId: "match-header" as const, label: "p1", opponent: P2_NAME },
      { page: pageB, testId: "match-header" as const, label: "p2", opponent: P1_NAME },
      { page: pageC, testId: "spectator-header" as const, label: "spectator", opponent: null },
    ];

    for (const shape of DESKTOP_SHAPES) {
      for (const theme of OVERLAY_THEMES) {
        for (const entry of pages) {
          const at = `${shape.name} ${theme}`;
          await entry.page.setViewportSize({ width: shape.width, height: shape.height });
          await setOverlayTheme(entry.page, theme);
          await entry.page.waitForTimeout(80);
          const metrics = await headerMetrics(entry.page, entry.testId);
          expectInsidePanel(metrics, at, entry.label);
          expectVictoryInside(metrics, at, entry.label);
          if (entry.opponent !== null) {
            expectLongNameGroup(metrics, entry.opponent, at, entry.label);
          }
          await expectShortGroupsFit(metrics, at, entry.label, [P1_NAME, P2_NAME]);
          await testInfo.attach(`score-${entry.label}-${shape.name}-${theme}`, {
            body: JSON.stringify(metrics, null, 2),
            contentType: "application/json",
          });
        }
      }
    }

    // Phone header unchanged: score + victory fit, names stay hidden.
    for (const entry of pages) {
      await entry.page.setViewportSize({
        width: MOBILE_SHAPE.width,
        height: MOBILE_SHAPE.height,
      });
      await setOverlayTheme(entry.page, "dark");
      await entry.page.waitForTimeout(80);
      const metrics = await headerMetrics(entry.page, entry.testId);
      expectInsidePanel(metrics, MOBILE_SHAPE.name, entry.label);
      expectVictoryInside(metrics, MOBILE_SHAPE.name, entry.label);
      for (const part of metrics.groups.flatMap((group) => group.parts)) {
        if (
          part.text === P1_NAME ||
          part.text === P2_NAME ||
          part.text === "Player 1" ||
          part.text === "Player 2"
        ) {
          expect(
            part.display,
            `${MOBILE_SHAPE.name} ${entry.label}: ${part.text} hidden on phone`,
          ).toBe("none");
        }
      }
    }
  } finally {
    for (const context of [contextA, contextB, contextC]) {
      await context.close().catch(() => undefined);
    }
  }
});
