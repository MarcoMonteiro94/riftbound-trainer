import { expect, test, type Page } from "@playwright/test";
import { STARTER_DECKS } from "../../src/lib/sim/cards";
import { closeSetup, openSetup, pinOneGame } from "./helpers";
import { chooseMode } from "./support/play";

test.beforeEach(({ page }) => pinOneGame(page));

const annie = STARTER_DECKS[0]!;
const table = (page: Page) => page.getByTestId("match-table");
const abandon = (page: Page) => page.getByRole("dialog", { name: "Confirm abandon match" });

test("changing the deck mid-match asks first and cancel keeps the table", async ({ page }) => {
  await page.goto("/practice?seed=1&vs=hotseat");
  await expect(table(page)).toBeVisible();
  await page.getByRole("button", { name: "Keep hand" }).click();
  const seq = await table(page).getAttribute("data-seq");
  const hand = page.getByRole("list", { name: "Opening hand" });
  const beforeHand = await hand.textContent();
  await openSetup(page);
  const p1 = page.getByLabel("Player 1 deck", { exact: true });

  await p1.selectOption("garen");
  const confirm = abandon(page);
  await expect(confirm).toBeVisible();
  await expect(confirm).toContainText("Abandon current match?");
  await expect(confirm.getByRole("button", { name: "Keep playing" })).toBeFocused();
  await expect(page).toHaveURL(/\/practice\?seed=1&vs=hotseat$/);
  await expect(table(page)).toHaveAttribute("data-seq", seq!);
  await expect(p1).toHaveValue("annie");

  await confirm.getByRole("button", { name: "Keep playing" }).click();
  await expect(confirm).toHaveCount(0);
  await expect(p1).toHaveValue("annie");
  await closeSetup(page);
  await expect(page).toHaveURL(/\/practice\?seed=1&vs=hotseat$/);
  await expect(table(page)).toHaveAttribute("data-seq", seq!);
  await expect(hand).toHaveText(beforeHand!);

  await openSetup(page);
  await p1.selectOption("garen");
  await abandon(page).getByRole("button", { name: "Abandon match" }).click();
  await expect(page).toHaveURL(/\/practice\?seed=1&vs=hotseat&p1=garen$/);
});

test("leaving practice with a live match asks before going home or back", async ({ page }) => {
  await page.goto("/practice?seed=1&setup=auto");
  // On a phone the header's Play link yields to Leave in the board rail (#504).
  const play = page
    .getByRole("link", { name: /^(Play|Leave)$/ })
    .filter({ visible: true })
    .first();
  await play.click();
  const confirm = abandon(page);
  await expect(confirm).toBeVisible();
  await confirm.getByRole("button", { name: "Keep playing" }).click();
  await expect(page).toHaveURL(/\/practice\?seed=1(&setup=auto)?$/);

  await play.click();
  await abandon(page).getByRole("button", { name: "Leave match" }).click();
  await expect(page).toHaveURL(/\/play$/);

  await chooseMode(page, "Bot");
  await page.getByRole("link", { name: "Play vs Bot" }).click();
  await expect(table(page)).toBeVisible();
  await page.waitForTimeout(200);
  await page.goBack();
  await expect(abandon(page)).toBeVisible();
  await expect(page).toHaveURL(/\/practice\?/);
  await abandon(page).getByRole("button", { name: "Keep playing" }).click();
  await expect(abandon(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/practice\?/);
});

test("deck edits ask before leaving and survive a reload as a restoreable draft", async ({
  page,
}) => {
  await page.goto("/decks/new");
  const name = `Guard draft ${Date.now()}`;
  await page.getByLabel("Deck name").fill(name);
  await expect(page.getByTestId("unsaved-indicator")).toHaveText("Unsaved changes");

  await page.getByRole("link", { name: "Cards", exact: true }).filter({ visible: true }).click();
  const confirm = page.getByRole("dialog", { name: "Confirm leave deck" });
  await expect(confirm).toBeVisible();
  await expect(confirm).toContainText("Discard unsaved changes?");
  await expect(confirm.getByRole("button", { name: "Stay" })).toBeFocused();
  await expect(page).toHaveURL(/\/decks\/new$/);
  await expect(page.getByLabel("Deck name")).toHaveValue(name);
  await confirm.getByRole("button", { name: "Stay" }).click();
  await expect(confirm).toHaveCount(0);

  await page.getByTestId("legend-select").selectOption(annie.legend);
  await page.getByTestId("champion-select").selectOption(annie.champion);
  await page.reload();
  const banner = page.getByTestId("draft-banner");
  await expect(banner).toBeVisible();
  await expect(banner).toContainText("Restore draft");
  await expect(banner).toContainText("Discard");
  await expect(page.getByLabel("Deck name")).toHaveValue("");

  await banner.getByRole("button", { name: "Restore draft" }).click();
  await expect(page.getByLabel("Deck name")).toHaveValue(name);
  await expect(page.getByTestId("legend-select")).toHaveValue(annie.legend);
  await expect(page.getByTestId("champion-select")).toHaveValue(annie.champion);
  await expect(banner).toHaveCount(0);
  await expect(page.getByTestId("unsaved-indicator")).toBeVisible();

  await page.getByRole("button", { name: "Save deck" }).click();
  await expect(page).toHaveURL(/\/decks\/[0-9a-f-]{36}/);
  await expect(page.getByTestId("draft-banner")).toHaveCount(0);
  const keys = await page.evaluate(() =>
    Object.keys(localStorage).filter((key) => key.startsWith("riftbound.deck-draft.")),
  );
  expect(keys).toEqual([]);
});

type Rgba = readonly [number, number, number, number];

function parseRgba(value: string): Rgba {
  const match = value.match(/^rgba?\(([^)]+)\)$/);
  if (!match) throw new Error(`Unsupported color format: ${value}`);
  const parts = match[1]!
    .split(/[\s,/]+/)
    .filter(Boolean)
    .map(Number);
  return [parts[0]!, parts[1]!, parts[2]!, parts[3] ?? 1];
}

function luminance([r, g, b]: Rgba): number {
  const channel = (value: number) => {
    const v = value / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrast(foreground: Rgba, background: Rgba): number {
  const [light, dark] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (light! + 0.05) / (dark! + 0.05);
}

test("abandon confirmation is opaque, readable and actionable on both themes", async ({
  page,
}, testInfo) => {
  await page.goto("/practice?seed=1&setup=auto");
  await expect(table(page)).toBeVisible();
  const play = page
    .getByRole("link", { name: /^(Play|Leave)$/ })
    .filter({ visible: true })
    .first();
  await play.click();
  const confirm = abandon(page);
  await expect(confirm).toBeVisible();

  const themes = ["dark", "light"] as const;
  for (const theme of themes) {
    await page.locator("html").evaluate((el, next) => el.setAttribute("data-theme", next), theme);
    const metrics = await confirm.evaluate((panel) => {
      const keep = [...panel.querySelectorAll("button")].find(
        (b) => b.textContent === "Keep playing",
      )!;
      const leave = [...panel.querySelectorAll("button")].find(
        (b) => b.textContent === "Leave match",
      )!;
      const text = panel.querySelector("p")!;
      const styleOf = (el: Element) => {
        const style = getComputedStyle(el);
        return { color: style.color, backgroundColor: style.backgroundColor };
      };
      const rectOf = (el: Element) => {
        const rect = el.getBoundingClientRect();
        return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
      };
      const panelRect = rectOf(panel);
      const hit = (x: number, y: number) => {
        const el = document.elementFromPoint(x, y);
        return {
          insidePanel: el?.closest('[data-testid="abandon-confirm"]') !== null,
          tag: el?.tagName ?? null,
          text: el?.textContent?.trim().slice(0, 40) ?? null,
        };
      };
      return {
        panel: styleOf(panel),
        keep: styleOf(keep),
        leave: styleOf(leave),
        text: styleOf(text),
        panelRect,
        keepRect: rectOf(keep),
        leaveRect: rectOf(leave),
        panelCenter: hit(panelRect.x + panelRect.width / 2, panelRect.y + panelRect.height / 2),
        leaveCenter: hit(
          rectOf(leave).x + rectOf(leave).width / 2,
          rectOf(leave).y + rectOf(leave).height / 2,
        ),
        overflowX: document.documentElement.scrollWidth > window.innerWidth,
        viewport: { width: window.innerWidth, height: window.innerHeight },
      };
    });

    const panelBackground = parseRgba(metrics.panel.backgroundColor);
    const keepBackground = parseRgba(metrics.keep.backgroundColor);
    const leaveBackground = parseRgba(metrics.leave.backgroundColor);
    expect(panelBackground[3], `${theme} panel background is opaque`).toBe(1);
    expect(keepBackground[3], `${theme} keep background is opaque`).toBe(1);
    expect(leaveBackground[3], `${theme} leave background is opaque`).toBe(1);
    for (const [name, color, background] of [
      ["panel text", parseRgba(metrics.text.color), panelBackground],
      ["keep text", parseRgba(metrics.keep.color), keepBackground],
      ["leave text", parseRgba(metrics.leave.color), leaveBackground],
    ] as const) {
      expect(contrast(color, background), `${theme} ${name} contrast`).toBeGreaterThanOrEqual(4.5);
    }
    expect(metrics.panelCenter.insidePanel, `${theme} panel center is not behind a card`).toBe(
      true,
    );
    expect(metrics.leaveCenter.insidePanel, `${theme} leave button center is hit`).toBe(true);
    expect(metrics.overflowX, `${theme} no horizontal overflow`).toBe(false);
    expect(metrics.panelRect.x, `${theme} panel fits left edge`).toBeGreaterThanOrEqual(0);
    expect(metrics.panelRect.y, `${theme} panel fits top edge`).toBeGreaterThanOrEqual(0);
    expect(metrics.panelRect.x + metrics.panelRect.width).toBeLessThanOrEqual(
      metrics.viewport.width,
    );
    expect(metrics.panelRect.y + metrics.panelRect.height).toBeLessThanOrEqual(
      metrics.viewport.height,
    );
    expect(metrics.keepRect.height, `${theme} Keep playing 44px target`).toBeGreaterThanOrEqual(44);
    expect(metrics.leaveRect.height, `${theme} Leave match 44px target`).toBeGreaterThanOrEqual(44);
    await testInfo.attach(`abandon-confirm-${theme}`, {
      body: await page.screenshot(),
      contentType: "image/png",
    });
  }

  await page.locator("html").evaluate((el) => el.setAttribute("data-theme", "dark"));
  const seq = await table(page).getAttribute("data-seq");
  await confirm.getByRole("button", { name: "Keep playing" }).click();
  await expect(confirm).toHaveCount(0);
  await expect(table(page)).toHaveAttribute("data-seq", seq!);
  await expect(page).toHaveURL(/\/practice\?seed=1&setup=auto/);

  await play.click();
  await expect(confirm).toBeVisible();
  await confirm.getByRole("button", { name: "Leave match" }).click();
  await expect(page).toHaveURL(/\/play$/);
});
