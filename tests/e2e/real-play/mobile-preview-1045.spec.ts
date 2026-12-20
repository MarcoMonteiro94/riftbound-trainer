import { expect, type Locator, type Page } from "@playwright/test";
import { endTurn, handCard, regionCards, startMatch } from "../../../scripts/play/driver";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

const SEED = 1;
const CARD = "Sneaky Deckhand";
const SHAPES = [
  { width: 390, height: 844, name: "390x844" },
  { width: 360, height: 740, name: "360x740" },
  { width: 844, height: 390, name: "844x390" },
] as const;

type Box = { x: number; y: number; width: number; height: number };

function overlap(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

async function longPress(target: Locator) {
  const box = (await target.boundingBox())!;
  const at = { clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 };
  // The open dialog inerts the table (#1068), so keep the element handle
  // instead of re-resolving a role locator for the finger lift.
  const handle = await target.elementHandle();
  if (handle === null) throw new Error("long press target disappeared");
  await handle.dispatchEvent("pointerdown", {
    pointerType: "touch",
    pointerId: 7,
    isPrimary: true,
    ...at,
  });
  await target.page().waitForTimeout(650);
  await handle.dispatchEvent("pointerup", { pointerType: "touch", pointerId: 7, ...at });
  await handle.dispose();
}

/** The visible "Play here" label of a destination button, or the button itself. */
async function playHereButton(
  page: Page,
  name: string,
): Promise<{ button: Locator; label: Locator }> {
  const button = page.getByRole("button", { name: `Play here: ${name}` });
  await expect(button).toBeVisible();
  return { button, label: button.getByText("Play here") };
}

/** At the centre of the Play here label the top element belongs to the destination, not the preview. */
async function expectPlayHereOnTop(page: Page, button: Locator, label: Locator): Promise<string> {
  const at = (await label.boundingBox())!;
  const expected = await button.getAttribute("aria-label");
  const top = await page.evaluate(
    ({ x, y }) => {
      const element = document.elementFromPoint(x, y);
      return {
        tag: element?.tagName ?? "",
        button: element?.closest("button")?.getAttribute("aria-label") ?? "",
        preview: element?.closest('[data-testid="card-preview"]') !== null,
      };
    },
    { x: at.x + at.width / 2, y: at.y + at.height / 2 },
  );
  expect(top.preview, `${expected}: the preview is not on top`).toBe(false);
  expect(top.button, `${expected}: the Play here button takes the tap`).toBe(expected);
  return `${top.tag} -> ${top.button}`;
}

async function expectNoPageScroll(page: Page, label: string) {
  const size = await page.evaluate(() => ({
    sh: document.scrollingElement!.scrollHeight,
    sw: document.scrollingElement!.scrollWidth,
    ih: innerHeight,
    iw: innerWidth,
  }));
  expect(size.sh, `${label}: vertical page scroll`).toBeLessThanOrEqual(size.ih);
  expect(size.sw, `${label}: horizontal page scroll`).toBeLessThanOrEqual(size.iw);
}

/** Plays one unit from the hand into a battlefield, checks every mobile shape and inspects the card. */
test("mobile: selecting a hand card keeps Play here visible, clickable and the card inspectable (#1045)", async ({
  page,
  proof,
  isMobile,
}) => {
  test.skip(!isMobile, "phone preview flow");
  test.setTimeout(120_000);
  test.info().annotations.push({
    type: "issue",
    description: "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/1045",
  });
  proof.seed = SEED;
  await startMatch(page, { deck: "annie", seed: SEED, skipAnimation: true });
  // Turn 2: three runes make Sneaky Deckhand (cost 3) playable, and its Deploy-like
  // text lets it be played to an open battlefield or to the Base.
  await endTurn(page);
  const card = handCard(page, CARD);
  await expect(card).toHaveAttribute("aria-pressed", "false");

  // A long press reads the card without selecting or playing it.
  await longPress(card.locator("[data-card-id]"));
  await expect(page.getByRole("dialog", { name: `${CARD}, large preview` })).toBeVisible();
  await expect(page.getByTestId("card-preview").getByTestId("card-text")).toContainText(
    "You may play me to an open battlefield.",
  );
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(card).toHaveAttribute("aria-pressed", "false");
  proof.note(`Long press opened the readable preview without selecting ${CARD}`);

  for (const shape of SHAPES) {
    await page.setViewportSize({ width: shape.width, height: shape.height });
    await expectNoPageScroll(page, shape.name);
    const before = (await card.boundingBox())!;
    await page.touchscreen.tap(before.x + before.width / 2, before.y + before.height / 2);

    // The tap selects the card for the play; no floating peek covers the board.
    await expect(card).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("play-action")).toBeVisible();
    await expect(page.getByTestId("card-preview")).toHaveCount(0);
    const hillock = await playHereButton(page, "Windswept Hillock");
    await expectPlayHereOnTop(page, hillock.button, hillock.label);
    const previews = page.locator('[data-testid="card-preview"], [data-testid="card-preview-dim"]');
    await expect(previews).toHaveCount(0);

    const destinations = page.getByRole("button", { name: /^Play here:/ });
    expect(
      await destinations.count(),
      `${shape.name}: Base and battlefields offered`,
    ).toBeGreaterThanOrEqual(2);
    for (let i = 0; i < (await destinations.count()); i++) {
      const destination = destinations.nth(i);
      const label = destination.getByText("Play here");
      const labelBox = (await label.boundingBox())!;
      const box = (await destination.boundingBox())!;
      const viewport = page.viewportSize()!;
      expect(labelBox.x, `${shape.name}: label left`).toBeGreaterThanOrEqual(0);
      expect(labelBox.y, `${shape.name}: label top`).toBeGreaterThanOrEqual(0);
      expect(labelBox.x + labelBox.width, `${shape.name}: label right`).toBeLessThanOrEqual(
        viewport.width + 1,
      );
      expect(labelBox.y + labelBox.height, `${shape.name}: label bottom`).toBeLessThanOrEqual(
        viewport.height + 1,
      );
      expect(box.width * box.height, `${shape.name}: destination target`).toBeGreaterThan(0);
      for (const other of await page.locator('[data-testid="card-preview"]').all()) {
        if (await other.isVisible()) expect(overlap(box, (await other.boundingBox())!)).toBe(false);
      }
    }
    const top = await expectPlayHereOnTop(page, hillock.button, hillock.label);
    proof.note(`${shape.name}: Play here visible and hit-test at its label returns ${top}`);
    await proof.shot(`mobile-${shape.name}-selected-no-blocking-preview`);
    await expectNoPageScroll(page, `${shape.name} selected`);
    await page.getByTestId("play-action").getByRole("button", { name: "Cancel" }).click();
    await expect(card).toHaveAttribute("aria-pressed", "false");
  }

  // Back to the phone portrait: the action bar offers View card (44px) on touch,
  // readable rules text in the dialog, closes with a 44px button and keeps the play.
  await page.setViewportSize({ width: 390, height: 844 });
  const box = (await card.boundingBox())!;
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  const action = page.getByTestId("play-action");
  const view = action.getByRole("button", { name: "View card" });
  await expect(view).toBeVisible();
  // Let the action grow in (it pops from 85% to 100%) before measuring its 44px target.
  await action.evaluate((el) =>
    Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)).catch(() => undefined),
  );
  const viewBox = (await view.boundingBox())!;
  expect(viewBox.width, "View card touch target width").toBeGreaterThanOrEqual(44);
  expect(viewBox.height, "View card touch target height").toBeGreaterThanOrEqual(44);
  await view.tap();
  const dialog = page.getByRole("dialog", { name: `${CARD}, large preview` });
  await expect(dialog).toBeVisible();
  await expect(page.getByTestId("card-preview").getByTestId("card-text")).toContainText(
    "You may play me to an open battlefield.",
  );
  const close = page.getByRole("button", { name: "Close preview" });
  await expect(close).toBeFocused();
  const closeBox = (await close.boundingBox())!;
  expect(closeBox.width, "Close preview touch target width").toBeGreaterThanOrEqual(44);
  expect(closeBox.height, "Close preview touch target height").toBeGreaterThanOrEqual(44);
  await proof.shot("mobile-390x844-view-card-dialog");
  await close.tap();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByTestId("card-preview")).toHaveCount(0);
  await expect(action).toBeVisible();
  await expect(card).toHaveAttribute("aria-pressed", "true");

  // With the preview closed, the same tap on Play here lands on the button and plays the card.
  const { button: here, label } = await playHereButton(page, "Windswept Hillock");
  const at = (await label.boundingBox())!;
  const top = await expectPlayHereOnTop(page, here, label);
  proof.note(`390x844 after inspect: Play here hit-test ${top}; playing ${CARD} there`);
  await page.touchscreen.tap(at.x + at.width / 2, at.y + at.height / 2);
  await expect
    .poll(async () =>
      (await regionCards(page, "Battlefield Windswept Hillock")).some((line) =>
        line.startsWith(CARD),
      ),
    )
    .toBe(true);
  const onBoard =
    (await regionCards(page, "Battlefield Windswept Hillock")).find((line) =>
      line.startsWith(CARD),
    ) ?? "";
  proof.note(`After tap on Play here: Battlefield Windswept Hillock holds ${onBoard}`);
  await proof.shot("mobile-390x844-played-on-battlefield");
  await expect(page.getByTestId("play-action")).toHaveCount(0);
  await expectNoPageScroll(page, "after play");
});

test("desktop: clicking a hand card keeps its hover preview off Play here and plays it (#1045)", async ({
  page,
  proof,
  isMobile,
}) => {
  test.skip(isMobile, "desktop preview flow");
  test.setTimeout(120_000);
  proof.seed = SEED;
  await startMatch(page, { deck: "annie", seed: SEED, skipAnimation: true });
  await endTurn(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  const card = handCard(page, CARD);
  // Hover still opens the floating preview on a mouse.
  await card.hover();
  await expect(page.locator('[data-testid="card-preview"][data-mode="hover"]')).toBeVisible();
  const hover = (await page.locator('[data-testid="card-preview"]').boundingBox())!;
  await card.click();
  await expect(page.getByTestId("play-action")).toBeVisible();
  await expect(page.locator('[data-testid="card-preview"]')).toHaveCount(0);
  const { button: here, label } = await playHereButton(page, "Windswept Hillock");
  expect(
    overlap(hover, (await label.boundingBox())!),
    "hover preview never covered Play here",
  ).toBe(false);
  const top = await expectPlayHereOnTop(page, here, label);
  proof.note(`1440x900: Play here hit-test ${top}; playing ${CARD} there`);
  await proof.shot("desktop-1440x900-selected");
  await here.click();
  await expect
    .poll(async () =>
      (await regionCards(page, "Battlefield Windswept Hillock")).some((line) =>
        line.startsWith(CARD),
      ),
    )
    .toBe(true);
  await proof.shot("desktop-1440x900-played-on-battlefield");
  await expect(page.getByTestId("play-action")).toHaveCount(0);
});
