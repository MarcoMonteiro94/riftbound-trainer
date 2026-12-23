import { expect, type Locator, type Page } from "@playwright/test";
import { answer, endTurn, playFromHand, startMatch } from "../../../scripts/play/driver";
import { realPlayUse, test } from "./support";

test.use(realPlayUse);

// #981: clicking or tapping a Battlefield opens the same large preview dialog as
// the cards (art + name, type and rules text) instead of the textless hover box;
// the dialog itself is much larger: two columns of art and text on desktop and
// landscape, ~92vw on a portrait phone. Opening it never plays, moves or picks,
// the page does not scroll, Esc / click outside close it and return focus.
const SEED = 1;
const BATTLEFIELD = "Altar to Unity";

interface Shape {
  readonly width: number;
  readonly height: number;
  readonly name: string;
}

const SHAPES: Record<"desktop" | "mobile", readonly Shape[]> = {
  desktop: [
    { width: 1440, height: 900, name: "desktop-1440x900" },
    { width: 1920, height: 1080, name: "desktop-1920x1080" },
  ],
  mobile: [
    { width: 390, height: 844, name: "mobile-390x844" },
    { width: 360, height: 740, name: "mobile-360x740" },
    { width: 844, height: 390, name: "landscape-844x390" },
  ],
};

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

async function expectNoPageScroll(page: Page, label: string) {
  const size = await page.evaluate(() => ({
    scrollHeight: document.documentElement.scrollHeight,
    scrollWidth: document.documentElement.scrollWidth,
    innerHeight: window.innerHeight,
    innerWidth: window.innerWidth,
  }));
  expect(size.scrollHeight, `${label}: vertical page scroll`).toBeLessThanOrEqual(size.innerHeight);
  expect(size.scrollWidth, `${label}: horizontal page scroll`).toBeLessThanOrEqual(size.innerWidth);
}

async function expectLargeDialog(page: Page, label: string, shape: Shape) {
  const dialog = page.getByRole("dialog", { name: `${label}, large preview` });
  await expect(dialog).toBeVisible();
  const preview = page.getByTestId("card-preview");
  await expect(preview).toHaveAttribute("data-mode", /^(dialog|touch)$/);
  await expect(preview.locator("h3")).toHaveText(label);
  const text = preview.getByTestId("card-text");
  await expect(text).toBeVisible();
  const close = page.getByRole("button", { name: "Close preview" });
  await expect(close).toBeFocused();
  const closeBox = (await close.boundingBox())!;
  expect(closeBox.width, `${shape.name}: close width`).toBeGreaterThanOrEqual(44);
  expect(closeBox.height, `${shape.name}: close height`).toBeGreaterThanOrEqual(44);

  const box = (await preview.boundingBox())!;
  const art = (await preview.getByTestId("card-art-frame").boundingBox())!;
  const textBox = (await text.boundingBox())!;
  const viewport = page.viewportSize()!;
  expect(box.x, `${shape.name}: preview left`).toBeGreaterThanOrEqual(0);
  expect(box.y, `${shape.name}: preview top`).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width, `${shape.name}: preview right`).toBeLessThanOrEqual(viewport.width + 1);
  expect(box.y + box.height, `${shape.name}: preview bottom`).toBeLessThanOrEqual(
    viewport.height + 1,
  );
  expect(art.width, `${shape.name}: art wider than the old 288px dialog`).toBeGreaterThan(300);
  expect(art.height, `${shape.name}: art taller than the old art`).toBeGreaterThan(120);
  const fontSize = await text.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(fontSize, `${shape.name}: rules text at body size`).toBeGreaterThanOrEqual(14);
  await expectNoPageScroll(page, shape.name);

  if (shape.name === "landscape-844x390") {
    // Landscape phones keep art and text side by side without scrolling.
    expect(art.x + art.width, `${shape.name}: art beside the text`).toBeLessThanOrEqual(
      textBox.x + 1,
    );
    const scroll = await preview.evaluate((el) => ({
      scroll: el.scrollHeight,
      client: el.clientHeight,
    }));
    expect(scroll.scroll, `${shape.name}: modal scrolls`).toBeLessThanOrEqual(scroll.client + 1);
  } else if (shape.width < 720) {
    // Portrait phones stack the art over the text and use almost the full width.
    expect(box.width, `${shape.name}: wider than the old 288px modal`).toBeGreaterThan(300);
    expect(textBox.y, `${shape.name}: text below the art`).toBeGreaterThanOrEqual(
      art.y + art.height - 1,
    );
  } else {
    // Desktop: generous two-column dialog, art left and text right.
    expect(box.width, `${shape.name}: desktop width`).toBeGreaterThan(600);
    expect(art.x + art.width, `${shape.name}: art beside the text`).toBeLessThanOrEqual(
      textBox.x + 1,
    );
    expect(
      Math.min(art.y + art.height, textBox.y + textBox.height) - Math.max(art.y, textBox.y),
      `${shape.name}: text beside art`,
    ).toBeGreaterThan(0);
  }
  return { box, art, textBox };
}

test("battlefield click/tap opens the large text dialog, and an inert card opens larger too", async ({
  page,
  proof,
}, testInfo) => {
  const mobile = testInfo.project.name === "mobile";
  proof.seed = SEED;
  await startMatch(page, { deck: "azir", seed: SEED, skipAnimation: true });

  const board = page.getByTestId("match-table");
  const battlefieldButton = page.getByRole("button", { name: `Preview ${BATTLEFIELD}` });
  await expect(battlefieldButton).toBeVisible();
  const seqBefore = await board.getAttribute("data-seq");

  // Hover stays a quick floating preview on desktop; click/tap is what opens the dialog.
  if (!mobile) {
    await battlefieldButton.hover();
    const hover = page.locator('[data-testid="card-preview"][data-mode="hover"]');
    await expect(hover).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    proof.note("Desktop hover still opens the floating battlefield preview");
    await page.mouse.move(2, 2);
    await expect(hover).toHaveCount(0);
  }

  for (const shape of SHAPES[mobile ? "mobile" : "desktop"]) {
    await page.setViewportSize({ width: shape.width, height: shape.height });
    await expect(battlefieldButton).toBeVisible();
    if (mobile) await battlefieldButton.tap();
    else await battlefieldButton.click();

    const preview = page.getByTestId("card-preview");
    await expect(preview).toHaveAttribute("data-landscape", "true");
    const { box, art } = await expectLargeDialog(page, BATTLEFIELD, shape);
    const text = preview.getByTestId("card-text");
    await expect(text).toContainText("When you hold here");
    await expect(text).toContainText("Recruit unit token");
    await expect(preview.locator("h3 + p")).toHaveText("Battlefield");
    proof.note(
      `${shape.name}: dialog ${Math.round(box.width)}x${Math.round(box.height)}, art ${Math.round(art.width)}x${Math.round(art.height)}, rules ${(await text.textContent())?.trim()}`,
    );
    await proof.shot(`battlefield-modal-${shape.name}`);

    // Clicking the reading surface does not dismiss it; Esc closes and returns focus.
    await preview.locator("h3").click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(battlefieldButton).toBeFocused();

    // Reopen and close on a click outside the panel.
    if (mobile) await battlefieldButton.tap();
    else await battlefieldButton.click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.getByTestId("card-preview-backdrop").click({ position: { x: 4, y: 4 } });
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(battlefieldButton).toBeFocused();
    await expect(board).toHaveAttribute("data-seq", seqBefore!);
    await expect(page.getByTestId("play-action")).toHaveCount(0);
  }

  // Back to the native viewport for the card path: play a unit from the hand,
  // move it to the battlefield (exhausted, inert), then open its large dialog.
  await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 });
  await playFromHand(page, "Clockwork Keeper");
  await answer(page, false);
  await endTurn(page);
  await page
    .getByRole("button", { name: /^Move Clockwork Keeper/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Move here: Altar to Unity" }).click();
  const pass = page.getByRole("button", { name: "Pass Focus" });
  if ((await pass.count()) > 0) await pass.click();
  const altar = page.getByRole("region", { name: "Battlefield Altar to Unity" });
  const unit = altar.getByRole("img", { name: /^Clockwork Keeper,/ }).first();
  await expect(unit).toBeVisible();
  const seqMoved = await board.getAttribute("data-seq");

  if (mobile) await longPress(unit);
  else await unit.click();
  const shape: Shape = mobile
    ? { width: 390, height: 844, name: "mobile-390x844" }
    : { width: 1440, height: 900, name: "desktop-1440x900" };
  const { box, art } = await expectLargeDialog(page, "Clockwork Keeper", shape);
  const cardText = page.getByTestId("card-preview").getByTestId("card-text");
  await expect(cardText).toContainText("as an additional cost to play me");
  await expect(page.getByTestId("card-preview").locator("h3 + p")).toContainText("Unit");
  if (mobile) {
    expect(art.width, "mobile card art wider than the old dialog").toBeGreaterThan(286);
    expect(art.height, "mobile card art taller than the old dialog").toBeGreaterThan(400);
  } else {
    expect(art.width, "desktop card art larger than the old dialog").toBeGreaterThan(400);
    expect(art.height, "desktop card art larger than the old dialog").toBeGreaterThan(600);
  }
  proof.note(
    `Inert Clockwork Keeper ${shape.name}: dialog ${Math.round(box.width)}x${Math.round(box.height)}, art ${Math.round(art.width)}x${Math.round(art.height)}, rules ${(await cardText.textContent())?.trim()}`,
  );
  await proof.shot(`inert-card-modal-${shape.name}`);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(
    (await page.evaluate(() => document.activeElement?.getAttribute("aria-label"))) ?? "",
  ).toContain("View Clockwork Keeper");
  await expect(board).toHaveAttribute("data-seq", seqMoved!);
});
