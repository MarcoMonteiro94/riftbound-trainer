/**
 * #1319: aba "Evolution" de `/admin/personas`, do banco até a tela. O admin abre
 * a aba, lê a frase, abre uma persona e vê a tabela; quem não é admin recebe 404
 * na página e na API.
 */
import { expect, test, type Page } from "@playwright/test";
import { NON_BETA_AUTH_STATE_PATH } from "./support/auth-state";
import { seedMeasurements } from "./support/evolution-seed";

const PAGE = "/admin/personas";
const TAB = `${PAGE}?tab=evolution`;
const API = "/api/admin/personas/evolution";

test.describe("regular account", () => {
  test.use({ storageState: NON_BETA_AUTH_STATE_PATH });

  test("gets 404 from the tab and from its API", async ({ page }) => {
    for (const path of [TAB, API]) {
      const answer = await page.request.get(path);
      expect(answer.status(), path).toBe(404);
      expect(await answer.text()).not.toContain("Evolution");
    }
    await page.goto(TAB);
    await expect(page.getByTestId("not-found")).toBeVisible();
  });
});

async function expectFits(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

test.describe("admin", () => {
  test.beforeAll(async () => {
    const at = (day: number) => Date.UTC(2027, 0, day, 12);
    const kuroz = { personaId: "kuroz7", deckId: "kennen-heart-of-the-tempest" };
    await seedMeasurements([
      { ...kuroz, wins: [32, 32, 32, 32], at: at(4) },
      { personaId: "VoidMuncher", deckId: "sett-the-boss", wins: [40, 40, 40, 40], at: at(4) },
      {
        ...kuroz,
        version: 1,
        // Deck novo: com o mesmo deck, a heurística jogaria as mesmas partidas.
        deckId: "reksai-void-burrower",
        wins: [48, 48, 48, 48],
        round: "e2e-round-2",
        at: at(11),
        paired: { difference: 0.25, half: 0.1 },
      },
    ]);
  });

  test("opens the tab, reads the answer, opens a persona and sees the tables", async ({ page }) => {
    await page.goto(PAGE);
    const tabs = page.getByRole("navigation", { name: "Sections" });
    await expect(tabs.getByRole("link", { name: "Matches" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await tabs.getByRole("link", { name: "Evolution" }).click();
    await expect(page).toHaveURL(TAB);
    const verdict = page.getByTestId("evolution-verdict");
    await expect(verdict).toContainText("The group is improving");
    await expect(verdict).toContainText("The margin goes from +10 to +15.");

    await page.getByRole("button", { name: "Show table" }).click();
    await expect(page.getByRole("region", { name: "Win rate table" })).toContainText("Jan 11");
    await page.getByRole("button", { name: "Show charts" }).click();
    await expect(page.getByTestId("bot-tile")).toHaveCount(4);

    const row = page.getByTestId("evolution-group-up").getByRole("button", { name: /kuroz7/ });
    await expect(row).toContainText("+25");
    await row.click();
    const detail = page.getByTestId("evolution-detail");
    await expect(detail.getByRole("table")).toContainText("Master");
    await expect(detail).toContainText("75% of 256 games, +25 from v0");
    await expectFits(page);

    for (const size of [
      { width: 390, height: 844 },
      { width: 360, height: 740 },
      { width: 844, height: 390 },
    ]) {
      await page.setViewportSize(size);
      await expectFits(page);
      const targets = [
        tabs.getByRole("link", { name: "Matches" }),
        tabs.getByRole("link", { name: "Evolution" }),
        page.getByRole("button", { name: "Show table" }),
        row,
      ];
      for (const target of targets) {
        expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      }
    }
  });

  test("explains when nothing was measured and recovers from a failed read", async ({ page }) => {
    let fail = true;
    await page.route(`**${API}`, (route) =>
      fail
        ? route.fulfill({ status: 503, json: { error: "unavailable" } })
        : route.fulfill({
            json: {
              state: "empty",
              title: "No measurements yet",
              body: "Nothing measured.",
              command: "measure",
              note: "Takes hours.",
            },
          }),
    );
    await page.goto(TAB);
    await expect(page.getByRole("alert").filter({ hasText: "Couldn’t load" })).toBeVisible();
    fail = false;
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByRole("heading", { name: "No measurements yet" })).toBeVisible();
    await expectFits(page);
  });
});
