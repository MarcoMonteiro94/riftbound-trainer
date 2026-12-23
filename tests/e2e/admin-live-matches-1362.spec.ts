/**
 * #1362: `/admin/personas`. Para visitante e conta comum a página, a API e o
 * menu não existem; o admin vê o item no menu e os estados da lista. O fluxo
 * com mesa real está em `online/live-matches-1362.spec.ts`.
 */
import { expect, test, type Page } from "@playwright/test";
import { NON_BETA_AUTH_STATE_PATH } from "./support/auth-state";

const PAGE = "/admin/personas";
const API = "/api/admin/personas";

/**
 * O corpo com o segmento pedido igualado: a resposta só pode repetir o endereço
 * que o próprio pedido mandou, como faz com qualquer rota inexistente.
 */
const asMissing = (body: string, segment: string) => body.replaceAll(segment, "SEGMENT");

async function expectMissing(page: Page): Promise<void> {
  const missing = await page.request.get("/admin/nothing-here");
  const answer = await page.request.get(PAGE);
  expect(missing.status()).toBe(404);
  expect(answer.status()).toBe(404);
  const body = await answer.text();
  expect(asMissing(body, "personas")).toBe(asMissing(await missing.text(), "nothing-here"));
  const marks = [...asMissing(body, "personas").matchAll(/.{0,80}persona.{0,80}/gi)];
  expect(marks.map((match) => match[0])).toEqual([]);

  const api = await page.request.get(API);
  const missingApi = await page.request.get("/api/admin/nothing-here");
  expect(api.status()).toBe(missingApi.status());
  const apiBody = asMissing(await api.text(), "personas");
  expect(apiBody).toBe(asMissing(await missingApi.text(), "nothing-here"));
  expect(apiBody).not.toMatch(/persona/i);
}

test.describe("regular account", () => {
  test.use({ storageState: NON_BETA_AUTH_STATE_PATH });

  test("gets the same answer as a page that does not exist and no menu item", async ({ page }) => {
    await expectMissing(page);
    for (const path of ["/play", "/account"]) {
      await page.goto(path);
      await expect(page.locator("main").first()).toBeVisible();
      expect(await page.content()).not.toMatch(/persona|\/admin\//i);
    }
    await page.goto(PAGE);
    await expect(page.getByTestId("not-found")).toBeVisible();
    await expect(page).not.toHaveTitle(/persona/i);
  });
});

test.describe("visitor", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("is sent to login like on any protected page", async ({ page }) => {
    const answer = await page.request.get(PAGE, { maxRedirects: 0 });
    const missing = await page.request.get("/admin/nothing-here", { maxRedirects: 0 });
    expect(answer.status()).toBe(missing.status());
    const api = await page.request.get(API);
    expect(api.status()).toBe(401);
    expect(await api.text()).not.toMatch(/persona/i);
  });
});

test.describe("admin", () => {
  const table = {
    code: "ABCD2345",
    mode: "ranked",
    players: {
      p1: { nick: "Kuroz7", legend: "Annie - Dark Child" },
      p2: { nick: "Alice", legend: "Garen - Might of Demacia" },
    },
    startedAt: Date.now() - 4 * 60_000,
    progress: { score: { p1: 3, p2: 1 }, turn: 5 },
  };

  test("reaches the list from the menu and from the account page", async ({ page, isMobile }) => {
    await page.route(`**${API}`, (route) => route.fulfill({ json: { live: [], recent: [] } }));
    await page.goto("/play");
    const link = page.getByTestId(isMobile ? "shell-admin-link-mobile" : "shell-admin-link");
    await expect(link).toBeVisible();
    const box = (await link.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(isMobile ? 44 : 32);
    await link.click();
    await expect(page).toHaveURL(PAGE);
    await expect(page.getByTestId("live-empty")).toBeVisible();

    await page.goto("/account");
    await page.getByTestId("account-admin-link").click();
    await expect(page).toHaveURL(PAGE);
  });

  test("shows loading, the error with Try again, then rows that fit the screen", async ({
    page,
  }) => {
    let fail = true;
    await page.route(`**${API}`, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 300));
      if (fail) return route.fulfill({ status: 503, json: { error: "unavailable" } });
      return route.fulfill({ json: { live: [table], recent: [] } });
    });
    await page.goto(PAGE);
    await expect(page.getByTestId("live-loading")).toBeVisible();
    await expect(page.getByTestId("live-error")).toBeVisible();
    fail = false;
    await page.getByRole("button", { name: "Try again" }).click();
    const row = page.getByTestId("live-table");
    await expect(row).toContainText("Kuroz7");
    await expect(row).toContainText("Turn 5");
    const watch = row.getByRole("link", { name: "Watch Kuroz7 vs Alice" });
    await expect(watch).toHaveAttribute("href", "/online/watch/ABCD2345");
    expect((await watch.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);

    // Sem tables: a lista muda sozinha, sem recarregar.
    await page.unroute(`**${API}`);
    await page.route(`**${API}`, (route) => route.fulfill({ json: { live: [], recent: [] } }));
    await expect(page.getByTestId("live-empty")).toBeVisible({ timeout: 10_000 });
  });
});
