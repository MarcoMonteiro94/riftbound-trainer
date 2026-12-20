import { newAuthedContext } from "./fixture";
/**
 * E2E #1025: regressão mobile do hub `/online` — Private room e Watch a match
 * lado a lado em 390x844, com o input de Watch estourando o card. No celular
 * os cards secundários empilham em 1 coluna e nenhum input passa do card;
 * desktop 1440x900 mantém 2 colunas, paisagem 844x390 segue utilizável, dark e
 * light, conta logada, e a sala privada também não estoura.
 */

import { expect, test, type Locator, type Page } from "@playwright/test";

const VIEWPORTS = [
  { name: "390x844", width: 390, height: 844, stacked: true },
  { name: "360x740", width: 360, height: 740, stacked: true },
  { name: "844x390", width: 844, height: 390, stacked: false },
  { name: "1440x900", width: 1440, height: 900, stacked: false },
] as const;

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

async function boxOf(locator: Locator, label: string): Promise<Box> {
  const box = await locator.boundingBox();
  expect(box, `${label}: boundingBox`).not.toBeNull();
  return box!;
}

async function overflowX(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
}

function expectInside(box: Box, container: Box, label: string): void {
  expect(box.x, `${label}: left`).toBeGreaterThanOrEqual(container.x - 0.5);
  expect(box.x + box.width, `${label}: right`).toBeLessThanOrEqual(
    container.x + container.width + 0.5,
  );
}

async function auditTouchTargets(page: Page, label: string): Promise<void> {
  const controls = await page.evaluate(() => {
    const root = document.querySelector("main");
    if (root === null) return [];
    const rows: { name: string; w: number; h: number }[] = [];
    const selector = 'button, a[href], input, select, [role="button"], [role="radio"]';
    for (const element of root.querySelectorAll<HTMLElement>(selector)) {
      if (!element.checkVisibility()) continue;
      const style = getComputedStyle(element);
      if (style.display === "none" || style.visibility === "hidden") continue;
      const rect = element.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;
      rows.push({
        name: (
          element.getAttribute("data-testid") ??
          element.getAttribute("aria-label") ??
          element.textContent ??
          ""
        )
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 50),
        w: rect.width,
        h: rect.height,
      });
    }
    return rows;
  });
  for (const control of controls) {
    expect(control.w, `${label}: ${control.name} width < 44`).toBeGreaterThanOrEqual(43.5);
    expect(control.h, `${label}: ${control.name} height < 44`).toBeGreaterThanOrEqual(43.5);
  }
}

async function expectHubLayout(
  page: Page,
  viewport: (typeof VIEWPORTS)[number],
  label: string,
): Promise<void> {
  await expect(page.getByRole("heading", { level: 1, name: "Play online" })).toBeVisible();
  const privateCard = page.getByRole("region", { name: "Private room" });
  const watchCard = page.getByRole("region", { name: "Watch a match" });
  await expect(privateCard).toBeVisible();
  await expect(watchCard).toBeVisible();
  const privateBox = await boxOf(privateCard, `${label} private card`);
  const watchBox = await boxOf(watchCard, `${label} watch card`);
  const width = viewport.width;
  const height = viewport.height;
  expect(privateBox.x, `${label}: private card left`).toBeGreaterThanOrEqual(-0.5);
  expect(privateBox.x + privateBox.width, `${label}: private card right`).toBeLessThanOrEqual(
    width + 0.5,
  );
  expect(watchBox.x, `${label}: watch card left`).toBeGreaterThanOrEqual(-0.5);
  expect(watchBox.x + watchBox.width, `${label}: watch card right`).toBeLessThanOrEqual(
    width + 0.5,
  );

  if (viewport.stacked) {
    expect(
      Math.abs(watchBox.x - privateBox.x),
      `${label}: cards share a column`,
    ).toBeLessThanOrEqual(0.5);
    expect(watchBox.y, `${label}: watch below private`).toBeGreaterThanOrEqual(
      privateBox.y + privateBox.height - 0.5,
    );
    expect(privateBox.width, `${label}: full-width private card`).toBeGreaterThanOrEqual(
      width - 48,
    );
    expect(watchBox.width, `${label}: full-width watch card`).toBeGreaterThanOrEqual(width - 48);
  } else {
    expect(watchBox.x, `${label}: watch beside private`).toBeGreaterThanOrEqual(
      privateBox.x + privateBox.width - 0.5,
    );
    expect(Math.abs(watchBox.y - privateBox.y), `${label}: two columns align`).toBeLessThanOrEqual(
      1,
    );
  }

  for (const inputId of ["join-code-inline", "watch-room-code-input"]) {
    const input = page.getByTestId(inputId);
    await expect(input).toBeVisible();
    const inputBox = await boxOf(input, `${label} ${inputId}`);
    const ownCard = inputId === "join-code-inline" ? privateCard : watchCard;
    const ownBox = await boxOf(ownCard, `${label} ${inputId} card`);
    expectInside(inputBox, ownBox, `${label} ${inputId}`);
    expect(inputBox.x, `${label} ${inputId} viewport left`).toBeGreaterThanOrEqual(-0.5);
    expect(inputBox.x + inputBox.width, `${label} ${inputId} viewport right`).toBeLessThanOrEqual(
      width + 0.5,
    );
    if (viewport.stacked) {
      expect(inputBox.width, `${label} ${inputId} spans the field`).toBeGreaterThanOrEqual(
        ownBox.width - 32,
      );
    } else {
      expect(inputBox.width, `${label} ${inputId} usable width`).toBeGreaterThanOrEqual(240);
    }
    const boxSizing = await input.evaluate((node) => getComputedStyle(node).boxSizing);
    expect(boxSizing, `${label} ${inputId} box sizing`).toBe("border-box");
  }

  if (!viewport.stacked) {
    await expect(page.getByTestId("quick-match")).toBeVisible();
  }
  expect(await overflowX(page), `${label}: horizontal overflow`).toBeLessThanOrEqual(0);
  await auditTouchTargets(page, label);
  if (viewport.name === "390x844" || viewport.name === "360x740") {
    expect(privateBox.width, `${label}: card not squeezed`).toBeGreaterThanOrEqual(width - 48);
    expect(height, `${label}: portrait height`).toBeGreaterThan(0);
  }
}

test("signed-in hub stacks Private room and Watch on phones and keeps two columns on desktop", async ({
  browser,
}) => {
  const context = await newAuthedContext(browser, { viewport: { width: 1440, height: 900 } });
  try {
    const page = await context.newPage();
    await page.goto("/online");
    await expect(page.getByTestId("account-chip")).toHaveAttribute("data-account", "signed-in");

    for (const viewport of VIEWPORTS) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
      await expectHubLayout(page, viewport, `hub ${viewport.name} dark`);
      await page.evaluate(() => document.documentElement.setAttribute("data-theme", "light"));
      await expectHubLayout(page, viewport, `hub ${viewport.name} light`);
    }
  } finally {
    await context.close();
  }
});

test("account hub keeps the same stacked mobile layout without overflow", async ({ browser }) => {
  const context = await newAuthedContext(browser, { viewport: { width: 390, height: 844 } });
  try {
    await context.addInitScript(() => {
      (
        window as unknown as { __RIFTBOUND_ONLINE_AUTH_TOKEN__?: string }
      ).__RIFTBOUND_ONLINE_AUTH_TOKEN__ = "tok-e2e-1025";
    });
    const page = await context.newPage();
    await page.goto("/online");
    await expect(page.getByTestId("account-chip")).toHaveAttribute("data-account", "signed-in");
    for (const viewport of [VIEWPORTS[0]!, VIEWPORTS[3]!] as const) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      for (const theme of ["dark", "light"] as const) {
        await page.evaluate(
          (next) => document.documentElement.setAttribute("data-theme", next),
          theme,
        );
        await expectHubLayout(page, viewport, `account ${viewport.name} ${theme}`);
      }
    }
  } finally {
    await context.close();
  }
});

test("private room view stacks its cards and keeps inputs inside them on phones", async ({
  browser,
}) => {
  const context = await newAuthedContext(browser, { viewport: { width: 390, height: 844 } });
  try {
    const page = await context.newPage();
    await page.goto("/online");
    await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
    await page.getByTestId("open-private").click();
    await expect(page.getByTestId("online-hub")).toHaveAttribute("data-view", "private");
    await page.getByText("Room options", { exact: true }).click();
    await expect(page.getByTestId("online-practice")).toBeVisible();

    for (const viewport of [VIEWPORTS[0]!, VIEWPORTS[1]!] as const) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      const createCard = page.getByRole("region", { name: "Create a room" });
      const joinCard = page.getByRole("region", { name: "Join with code" });
      await expect(createCard).toBeVisible();
      await expect(joinCard).toBeVisible();
      const createBox = await boxOf(createCard, "create card");
      const joinBox = await boxOf(joinCard, "join card");
      expect(Math.abs(joinBox.x - createBox.x), "private cards share a column").toBeLessThanOrEqual(
        0.5,
      );
      expect(joinBox.y, "join below create").toBeGreaterThanOrEqual(
        createBox.y + createBox.height - 0.5,
      );
      expect(createBox.width, "create card full width").toBeGreaterThanOrEqual(viewport.width - 48);
      expect(joinBox.width, "join card full width").toBeGreaterThanOrEqual(viewport.width - 48);

      for (const [inputId, cardBox] of [
        ["online-create-name", createBox],
        ["online-join-name", joinBox],
        ["online-join-code", joinBox],
      ] as const) {
        const input = page.getByTestId(inputId);
        const inputBox = await boxOf(input, `${viewport.name} ${inputId}`);
        expectInside(inputBox, cardBox, `${viewport.name} ${inputId}`);
        expect(inputBox.width, `${viewport.name} ${inputId} field width`).toBeGreaterThanOrEqual(
          cardBox.width - 32,
        );
      }
      const practiceLabel = page.getByTestId("online-practice").locator("xpath=..");
      const labelBox = await boxOf(practiceLabel, "practice label");
      expect(labelBox.width, "practice label width").toBeGreaterThanOrEqual(43.5);
      expect(labelBox.height, "practice label height").toBeGreaterThanOrEqual(43.5);
      expect(await overflowX(page), `${viewport.name} private overflow`).toBeLessThanOrEqual(0);
    }
  } finally {
    await context.close();
  }
});
