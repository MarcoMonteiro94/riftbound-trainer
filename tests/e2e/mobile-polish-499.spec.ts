import { expect, test } from "@playwright/test";
import { clickHeaderButton } from "./helpers";
import { openHistory } from "./support/play";

// #499: at 390x844 the result card's "Replay same shuffle" stays on one line and the
// match-history badge shares the line of its match.
test.use({ viewport: { width: 390, height: 844 } });

test("Replay same shuffle stays on one line on the result card", async ({ page }) => {
  await page.goto("/practice?seed=1&vs=hotseat");
  await expect(page.getByRole("heading", { name: /mulligan/i })).toBeVisible();
  await clickHeaderButton(page, "Concede");
  await page.getByRole("button", { name: "Concede game" }).click();
  const replay = page
    .getByTestId("game-result")
    .getByRole("button", { name: "Replay same shuffle" });
  await expect(replay).toBeVisible();
  // The text is one line box: a single client rect (a wrapped label yields one per line).
  const lines = await replay.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return range.getClientRects().length;
  });
  expect(lines).toBe(1);
  const box = (await replay.boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(390);
});

test("the history badge sits on the same line as its match", async ({ page }) => {
  await page.goto("/play");
  await page.evaluate(() =>
    localStorage.setItem(
      "riftbound.practice.results",
      JSON.stringify(
        (["p2", "p1"] as const).map((winner, i) => ({
          id: `r${i}`,
          endedAt: "2026-12-16T10:00:00Z",
          label: "Annie · Seed 3",
          deck: "Annie",
          opponent: "Garen",
          vs: "bot",
          level: "facil",
          seed: 3 + i,
          winner,
          reason: "victory",
          turns: 7,
          href: "/practice?seed=3&vs=bot",
        })),
      ),
    ),
  );
  await page.reload();
  await openHistory(page);
  const rows = page.getByTestId("recent-match");
  await expect(rows).toHaveCount(2);
  for (const i of [0, 1]) {
    const row = rows.nth(i);
    const badge = (await row.locator("span").first().boundingBox())!;
    const title = (await row.getByTestId("recent-match-title").boundingBox())!;
    expect(Math.abs(badge.y + badge.height / 2 - (title.y + title.height / 2))).toBeLessThan(
      Math.max(badge.height, title.height),
    );
    expect(badge.x + badge.width).toBeLessThanOrEqual(title.x);
  }
});
