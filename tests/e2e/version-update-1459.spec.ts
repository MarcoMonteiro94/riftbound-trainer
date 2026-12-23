import { expect, test, type Page } from "@playwright/test";
import { clickHeaderButton } from "./helpers";

// #1459: uma aba aberta antes de uma publicação fica na versão antiga. A versão
// nova é simulada pela resposta de /version; o id da aba é injetado porque o
// build de E2E não tem NEXT_DEPLOYMENT_ID.

const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

/**
 * O primeiro documento da aba é a versão antiga; os seguintes, a nova (ou de
 * novo a antiga com `stuck`, a versão que continua diferente depois da recarga).
 */
async function openOldTab(page: Page, { stuck = false } = {}) {
  await page.route("**/_next/image*", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }),
  );
  await page.route("**/version", (route) => route.fulfill({ json: { id: "dpl_new" } }));
  await page.addInitScript((keepOld) => {
    const loads = Number(window.sessionStorage.getItem("e2e.loads") ?? 0) + 1;
    window.sessionStorage.setItem("e2e.loads", String(loads));
    (window as Window & { __RIFTBOUND_E2E_DPL__?: string }).__RIFTBOUND_E2E_DPL__ =
      keepOld || loads === 1 ? "dpl_old" : "dpl_new";
  }, stuck);
}

const banner = (page: Page) => page.getByTestId("offline-update-banner");
const documentLoads = (page: Page) =>
  page.evaluate(() => Number(window.sessionStorage.getItem("e2e.loads")));

/** Troca de página pela navegação do site (sidebar no desktop, tab bar no celular). */
async function goByNav(page: Page, path: string) {
  await page.locator(`nav a[href="${path}"]`).filter({ visible: true }).first().click();
  await expect(page).toHaveURL(new RegExp(`${path}$`));
}

test("out of a match the old tab says so, and the next page change loads the new version", async ({
  page,
}) => {
  await openOldTab(page);
  await page.goto("/decks");
  await expect(banner(page)).toContainText("A new version is ready.");
  await expect(banner(page).getByRole("button", { name: "Reload" })).toBeVisible();

  await goByNav(page, "/cards");
  await expect.poll(() => documentLoads(page)).toBe(2);
  await expect(banner(page)).toHaveCount(0);
});

test("a version that stays different after loading does not loop", async ({ page }) => {
  await openOldTab(page, { stuck: true });
  await page.goto("/decks");
  await expect(banner(page)).toBeVisible();

  await goByNav(page, "/cards");
  await expect.poll(() => documentLoads(page)).toBe(2);
  await expect(banner(page)).toBeVisible();

  await goByNav(page, "/decks");
  await expect(banner(page)).toBeVisible();
  expect(await documentLoads(page)).toBe(2);
});

test("in a match there is no notice and no reload; the result has the notice", async ({ page }) => {
  await openOldTab(page);
  const checked = page.waitForResponse("**/version");
  await page.goto("/practice?scenario=occupied-battlefield");
  await expect(page.getByTestId("match-table")).toBeVisible();
  await checked;
  // Voltar para a aba pergunta a versão de novo.
  const again = page.waitForResponse("**/version");
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await again;
  await expect(banner(page)).toHaveCount(0);

  await clickHeaderButton(page, "Concede");
  await page.getByRole("button", { name: "Concede game" }).click();
  const result = page.getByTestId("game-result");
  await expect(result).toBeVisible();
  await expect(result.getByTestId("offline-update-banner")).toContainText(
    "A new version is ready.",
  );
  await expect(banner(page)).toHaveCount(1);
  expect(await documentLoads(page)).toBe(1);

  await result.getByRole("link", { name: "Back to Play" }).click();
  await expect(page).toHaveURL(/\/play$/);
  await expect.poll(() => documentLoads(page)).toBe(2);
});

test("table screens have no page notice and leaving one loads the new version", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openOldTab(page);
  const answered = page.waitForResponse("**/version");
  await page.goto("/play/replay/nope");
  await expect(page.getByRole("heading", { name: "No replay for this match" })).toBeVisible();
  await answered;
  await expect(banner(page)).toHaveCount(0);
  const scroll = await page.evaluate(
    () => document.documentElement.scrollHeight - window.innerHeight,
  );
  expect(scroll).toBe(0);

  await page.getByRole("link", { name: "Back to matches" }).click();
  await expect.poll(() => documentLoads(page)).toBe(2);
});

test("an unsaved deck is not lost", async ({ page }) => {
  await openOldTab(page);
  await page.goto("/decks/new");
  await expect(banner(page)).toBeVisible();
  const name = page.getByLabel("Deck name");
  await name.fill("Unsaved brew");
  await expect(page.getByTestId("unsaved-indicator")).toBeVisible();

  await page.locator('nav a[href="/cards"]').filter({ visible: true }).first().click();
  await expect(page.getByText("Discard unsaved changes?")).toBeVisible();
  expect(await documentLoads(page)).toBe(1);
  await expect(name).toHaveValue("Unsaved brew");
});

test("the version route works signed out and gives only the id", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const response = await context.request.get(`${baseURL}/version`, { maxRedirects: 0 });
  expect(response.status()).toBe(200);
  expect(response.headers()["cache-control"]).toContain("no-store");
  expect(await response.json()).toEqual({ id: null });

  const page = await context.newPage();
  await openOldTab(page);
  await page.goto(`${baseURL}/login`);
  await expect(banner(page)).toBeVisible();
  await context.close();
});

// O aviso fica no fluxo da página: não cobre botão nenhum.
for (const viewport of [
  { width: 390, height: 844 },
  { width: 360, height: 740 },
  { width: 844, height: 390 },
  { width: 1440, height: 900 },
]) {
  const label = `${viewport.width}x${viewport.height}`;
  test(`the notice covers no button at ${label}`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "viewports are set per case");
    await page.setViewportSize(viewport);
    await openOldTab(page, { stuck: true });
    for (const path of ["/play", "/decks", "/decks/new", "/decks/import", "/cards", "/account"]) {
      await page.goto(path);
      await expect(banner(page), path).toBeVisible();
      await page.waitForLoadState("networkidle");
      await page.screenshot({
        path: testInfo.outputPath(`${label}${path.replace(/\//g, "-")}.png`),
      });
      expect(await coveredControls(page), `${label} ${path}`).toEqual([]);
    }
  });
}

// No resultado o aviso faz parte do cartão: tudo continua ao alcance e na tela.
for (const viewport of [
  { width: 390, height: 844 },
  { width: 360, height: 740 },
  { width: 844, height: 390 },
  { width: 1440, height: 900 },
]) {
  const label = `${viewport.width}x${viewport.height}`;
  test(`the result fits the notice and its buttons at ${label}`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "viewports are set per case");
    await page.setViewportSize(viewport);
    await openOldTab(page, { stuck: true });
    await page.goto("/practice?scenario=occupied-battlefield");
    await clickHeaderButton(page, "Concede");
    await page.getByRole("button", { name: "Concede game" }).click();
    const result = page.getByTestId("game-result");
    await expect(result.getByTestId("offline-update-banner")).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`${label}-result.png`) });
    const controls = result.locator("button, a[href]");
    for (const control of await controls.all()) {
      await control.click({ trial: true });
    }
    const box = (await result.boundingBox())!;
    expect(box.y, label).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height, label).toBeLessThanOrEqual(viewport.height);
  });
}

/** Controles da tela que se sobrepõem ao aviso, no topo e no fim da página. */
function coveredControls(page: Page) {
  return page.evaluate(() => {
    const notice = document.querySelector('[data-testid="offline-update-banner"]')!;
    const covered: string[] = [];
    for (const scroll of [0, document.documentElement.scrollHeight]) {
      window.scrollTo(0, scroll);
      const over = notice.getBoundingClientRect();
      for (const control of document.querySelectorAll<HTMLElement>("button, a[href], input")) {
        if (notice.contains(control) || control.getClientRects().length === 0) continue;
        const box = control.getBoundingClientRect();
        const width = Math.min(box.right, over.right) - Math.max(box.left, over.left);
        const height = Math.min(box.bottom, over.bottom) - Math.max(box.top, over.top);
        // O link "Skip to content" fica fora da tela até ganhar foco.
        if (width <= 1 || height <= 1 || box.bottom <= 0) continue;
        // Coberto só conta se o aviso estiver por cima (a barra fixa do topo passa por ele).
        const hit = document.elementFromPoint(
          Math.max(box.left, over.left) + width / 2,
          Math.max(box.top, over.top) + height / 2,
        );
        if (hit !== null && notice.contains(hit)) {
          covered.push((control.getAttribute("aria-label") ?? control.textContent ?? "").trim());
        }
      }
    }
    return covered;
  });
}
