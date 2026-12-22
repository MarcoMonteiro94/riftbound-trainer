import { expect, test, type Locator, type Page } from "@playwright/test";
import { expectDecisionCentred } from "./support/decision-center";

const decision = (page: Page) => page.getByTestId("decision");

async function hit(locator: Locator): Promise<boolean> {
  return locator.evaluate((element) => {
    const r = element.getBoundingClientRect();
    const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return top !== null && (top === element || element.contains(top));
  });
}

test("#1284 desktop: the side panel stays clickable and keyboard reachable with a decision open", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop side panel");
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/practice?scenario=abandoned-hall");

  const dialog = decision(page);
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute("role", "dialog");
  await expect(dialog).not.toHaveAttribute("aria-modal", "true");
  await expect(dialog.locator("h2")).toBeFocused();
  await expectDecisionCentred(page, "panel live decision");

  // The layer covers only the board field, never the side panel, and the panel
  // controls are the topmost element at their centres (elementFromPoint).
  const geometry = await page.evaluate(() => {
    const layer = document.querySelector<HTMLElement>('[data-testid="decision-layer"]')!;
    const panel = document.querySelector<HTMLElement>('[data-area="panel"]')!;
    const field = document.querySelector<HTMLElement>('[data-area="field"]')!;
    const layerBox = layer.getBoundingClientRect();
    const panelBox = panel.getBoundingClientRect();
    const fieldBox = field.getBoundingClientRect();
    const overlap =
      Math.max(
        0,
        Math.min(layerBox.right, panelBox.right) - Math.max(layerBox.left, panelBox.left),
      ) *
      Math.max(
        0,
        Math.min(layerBox.bottom, panelBox.bottom) - Math.max(layerBox.top, panelBox.top),
      );
    const panelCenter = document.elementFromPoint(
      panelBox.x + panelBox.width / 2,
      panelBox.y + panelBox.height / 2,
    );
    return {
      overlap,
      panelHit: panelCenter !== null && (panelCenter === panel || panel.contains(panelCenter)),
      layerCoversField:
        layerBox.x <= fieldBox.x + 1 &&
        layerBox.y <= fieldBox.y + 1 &&
        layerBox.right >= fieldBox.right - 1 &&
        layerBox.bottom >= fieldBox.bottom - 1,
    };
  });
  expect(geometry.overlap, "scrim does not cover the side panel").toBe(0);
  expect(geometry.panelHit, "side panel is the topmost element at its centre").toBe(true);
  expect(geometry.layerCoversField, "scrim covers the board field").toBe(true);

  const header = page.getByTestId("match-header");
  const panel = page.locator('[data-area="panel"]');
  for (const control of [
    header.getByRole("button", { name: "Undo", exact: true }),
    header.getByTestId("history-toggle"),
    header.getByRole("button", { name: "Redo", exact: true }),
    header.getByRole("button", { name: "Help", exact: true }),
    header.getByRole("button", { name: "Setup", exact: true }),
    header.getByRole("link", { name: /Play/ }),
    panel.getByRole("button", { name: "Copy log" }),
  ]) {
    await expect(control).toBeVisible();
    expect(await hit(control), `${await control.getAttribute("aria-label")} hit-testable`).toBe(
      true,
    );
  }

  // Chain card zoom works and returns to the still-open decision.
  const chain = page.getByRole("region", { name: "Chain", exact: true });
  const zoom = chain.getByRole("button", { name: /^View / }).first();
  await expect(zoom).toBeVisible();
  expect(await hit(zoom), "Chain card zoom hit-testable").toBe(true);
  await zoom.click();
  await expect(page.getByTestId("card-preview-backdrop")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("card-preview-backdrop")).toHaveCount(0);
  await expect(dialog).toHaveAttribute("role", "dialog");

  // Log toggles respond while the decision stays open.
  const earlier = panel.getByRole("button", { name: /earlier turns/i });
  await expect(earlier).toBeVisible();
  await expect(earlier).toHaveAttribute("aria-expanded", "false");
  await earlier.click();
  await expect(panel.getByRole("button", { name: "Hide earlier turns" })).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  const keyEvents = panel.getByRole("button", { name: "Key events" });
  const keyBefore = await keyEvents.getAttribute("aria-pressed");
  await keyEvents.click();
  await expect(keyEvents).not.toHaveAttribute("aria-pressed", keyBefore ?? "");

  // Copy log answers from the live panel.
  await panel.getByRole("button", { name: "Copy log" }).click();
  await expect(panel.locator('[data-testid="log-section"] [aria-live="polite"]')).toContainText(
    /Copied\.|Couldn't copy\./,
  );

  // The log scroller is under the pointer (not the scrim) and scrolls if it overflows.
  const logHit = await page.evaluate(() => {
    const log = document.querySelector<HTMLElement>('[data-testid="turn-log"]')!;
    const r = log.getBoundingClientRect();
    const top = document.elementFromPoint(r.x + r.width / 2, r.y + Math.min(r.height / 2, 20));
    const before = log.scrollTop;
    log.scrollTop = log.scrollHeight;
    return {
      hit: top !== null && (top === log || log.contains(top)),
      before,
      after: log.scrollTop,
      scrollable: log.scrollHeight > log.clientHeight + 1,
    };
  });
  expect(logHit.hit, "log scroller is under the pointer").toBe(true);
  if (logHit.scrollable)
    expect(logHit.after, "log scrolls with the decision open").toBeGreaterThan(0);

  // History popover can extend over the board but stays above the scrim.
  await header.getByTestId("history-toggle").click();
  const timeline = page.getByTestId("history-timeline");
  await expect(timeline).toBeVisible();
  expect(await hit(timeline), "history popover hit-testable over the board").toBe(true);
  await page.keyboard.press("Escape");
  await expect(timeline).toHaveCount(0);

  // Help opens above the decision and returns to it.
  await header.getByRole("button", { name: "Help", exact: true }).click();
  await expect(page.getByTestId("help-overlay")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("help-overlay")).toHaveCount(0);
  await expect(dialog).toHaveAttribute("role", "dialog");

  // Setup opens above the decision; closing restores the live decision.
  await header.getByRole("button", { name: "Setup", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Setup" })).toBeVisible();
  await page.getByRole("button", { name: "Close setup" }).click();
  await expect(page.locator("#practice-setup")).toHaveCount(0);
  await expect(dialog).toHaveAttribute("role", "dialog");
  expect(await hit(header.getByRole("button", { name: "Setup", exact: true }))).toBe(true);

  // Leave (Play back link) asks for confirmation without losing the decision.
  await header.getByRole("link", { name: /Play/ }).click();
  const confirm = page.getByTestId("abandon-confirm");
  await expect(confirm).toBeVisible();
  await confirm.getByRole("button", { name: "Keep playing" }).click();
  await expect(confirm).toHaveCount(0);
  await expect(dialog).toHaveAttribute("role", "dialog");

  // Tab walks out of the dialog into the live panel.
  await dialog.locator("h2").focus();
  let reachedPanel = false;
  for (let index = 0; index < 30; index += 1) {
    await page.keyboard.press("Tab");
    const insidePanel = await page.evaluate(() => {
      const active = document.activeElement as HTMLElement | null;
      const el = document.querySelector('[data-area="panel"]');
      const head = document.querySelector('[data-testid="match-header"]');
      return (
        active !== null &&
        ((el !== null && el.contains(active)) || (head !== null && head.contains(active)))
      );
    });
    if (insidePanel) {
      reachedPanel = true;
      break;
    }
  }
  expect(reachedPanel, "Tab reaches the live side panel").toBe(true);
  await testInfo.attach("decision-panel-live-1440x900", {
    body: await page.screenshot(),
    contentType: "image/png",
  });
});
