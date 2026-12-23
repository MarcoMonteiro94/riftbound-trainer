import { expect, test, type Page } from "@playwright/test";

// #1078: on a crowded battlefield the "Play here" target must stay on top and take
// the tap. The fixture is a real match state (fixed deck and seed) where p1 controls
// Bandle Scouts' Academy with Recruit x4, more units and a Facedown, and holds a
// [Hidden] Sneaky Deckhand to play there. Outside targeting the cards stay usable.
const SCENARIO = "/practice?scenario=crowded-field-1078";
const BATTLEFIELD = "Bandle Scouts' Academy";
const THEMES = ["dark", "light"] as const;

const SHAPES = {
  mobile: [
    { width: 390, height: 844, name: "390x844" },
    { width: 360, height: 740, name: "360x740" },
    { width: 844, height: 390, name: "844x390" },
  ],
  desktop: [{ width: 1440, height: 900, name: "1440x900" }],
} as const;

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

async function shot(page: Page, name: string) {
  await test.info().attach(name, { body: await page.screenshot(), contentType: "image/png" });
}

async function openCrowded(page: Page, theme: (typeof THEMES)[number]) {
  await page.goto(SCENARIO);
  await expect(page.getByTestId("match-table")).toBeVisible();
  await page.evaluate((value) => document.documentElement.setAttribute("data-theme", value), theme);
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
  const field = page.getByRole("region", { name: `Battlefield ${BATTLEFIELD}` });
  await expect(field).toBeVisible();
  await expect(field.getByRole("img", { name: /^Recruit,/ })).toHaveCount(4);
  await expect(field.getByRole("region", { name: /^Facedown Zone at/ })).toBeVisible();
  await expect(field.getByTestId("facedown-label")).toHaveText("Facedown");
  return field;
}

async function selectHiddenCard(page: Page, mobile: boolean) {
  const card = page
    .getByRole("list", { name: "Cards in your hand" })
    .getByRole("button", { name: /^Select Sneaky Deckhand/ });
  await expect(card).toHaveAttribute("aria-pressed", "false");
  if (mobile) {
    const box = (await card.boundingBox())!;
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  } else await card.click();
  await expect(card).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("play-action")).toBeVisible();
  await expect(
    page.locator('[data-testid="card-preview"], [data-testid="card-preview-dim"]'),
  ).toHaveCount(0);
}

/**
 * At the centre, the label and a 5x5 grid of the Play here button the top element is
 * the button itself, not a unit, Facedown card, preview or toast.
 */
async function expectPlayHereTopmost(page: Page, name: string) {
  const button = page.getByRole("button", { name: `Play here: ${BATTLEFIELD}` });
  await expect(button).toBeVisible();
  const label = button.getByText("Play here");
  const layout = await button.evaluate((el) => {
    const button = el as HTMLButtonElement;
    const rect = button.getBoundingClientRect();
    const span = button.querySelector("span")!;
    const spanRect = span.getBoundingClientRect();
    const battlefield = button.closest('[data-area="battlefield"]')!;
    const inside = (r: DOMRect) =>
      r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1;
    const hitInfo = (x: number, y: number) => {
      const hit = document.elementFromPoint(x, y);
      return {
        self: hit !== null && (hit === button || button.contains(hit)),
        preview: hit?.closest('[data-testid="card-preview"]') !== null,
        toast: hit?.closest("[data-top-toast], [data-testid='match-toasts']") !== null,
        tag: hit?.tagName ?? "",
      };
    };
    const N = 5;
    let hits = 0;
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N; j++) {
        const x = rect.left + ((i + 0.5) / N) * rect.width;
        const y = rect.top + ((j + 0.5) / N) * rect.height;
        const info = hitInfo(x, y);
        if (info.self && !info.preview && !info.toast) hits++;
      }
    }
    const center = hitInfo(rect.left + rect.width / 2, rect.top + rect.height / 2);
    const labelHit = hitInfo(
      spanRect.left + spanRect.width / 2,
      spanRect.top + spanRect.height / 2,
    );
    return {
      width: rect.width,
      height: rect.height,
      inViewport: inside(rect),
      labelInViewport: inside(spanRect),
      labelText: (span.textContent ?? "").trim(),
      hits,
      total: N * N,
      center,
      labelHit,
      centerTag: center.tag,
      labelTag: labelHit.tag,
      battlefieldUnits: battlefield.querySelectorAll("[data-card-id]").length,
      recruits: battlefield.querySelectorAll('[role="img"][aria-label^="Recruit,"]').length,
    };
  });
  expect(layout.labelText, `${name}: label text`).toBe("Play here");
  expect(layout.width, `${name}: target width`).toBeGreaterThanOrEqual(44);
  expect(layout.height, `${name}: target height`).toBeGreaterThanOrEqual(44);
  expect(layout.inViewport, `${name}: destination in viewport`).toBe(true);
  expect(layout.labelInViewport, `${name}: label in viewport`).toBe(true);
  expect(layout.battlefieldUnits, `${name}: crowded battlefield`).toBeGreaterThanOrEqual(9);
  expect(layout.recruits, `${name}: Recruit x4`).toBe(4);
  expect(layout.center.self, `${name}: button centre hit-test`).toBe(true);
  expect(layout.labelHit.self, `${name}: label hit-test`).toBe(true);
  expect(layout.centerTag, `${name}: button itself on top`).toBe("BUTTON");
  expect(layout.labelTag, `${name}: label centre returns the button`).toBe("BUTTON");
  expect(layout.center.preview || layout.labelHit.preview, `${name}: no preview on top`).toBe(
    false,
  );
  expect(layout.center.toast || layout.labelHit.toast, `${name}: no toast on top`).toBe(false);
  expect(layout.hits, `${name}: every point of Play here takes the tap`).toBe(layout.total);
  return { button, label, layout };
}

async function tapPlayHere(page: Page, name: string, mobile: boolean) {
  const label = page.getByRole("button", { name: `Play here: ${name}` }).getByText("Play here");
  if (mobile) {
    const at = (await label.boundingBox())!;
    await page.touchscreen.tap(at.x + at.width / 2, at.y + at.height / 2);
  } else await page.getByRole("button", { name: `Play here: ${name}` }).click();
}

async function expectAfterPlayAndInspectable(page: Page, mobile: boolean, label: string) {
  const field = page.getByRole("region", { name: `Battlefield ${BATTLEFIELD}` });
  await expect
    .poll(async () => {
      const labels = await field
        .getByRole("img")
        .evaluateAll((els) => els.map((el) => el.getAttribute("aria-label") ?? ""));
      return labels.filter((value) => value.startsWith("Sneaky Deckhand")).length;
    })
    .toBe(3);
  await expect(page.getByRole("button", { name: /^Play here:/ })).toHaveCount(0);
  await expect(page.getByTestId("play-action")).toHaveCount(0);
  await expect(page.locator("[data-play]")).toHaveCount(0);

  // Outside targeting the cards are still theirs: no target sits above them and the
  // battlefield opens its large preview again.
  const card = field.getByRole("img", { name: /^Daring Poro,/ }).first();
  const topInfo = await card.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    const battlefield = el.closest('[data-area="battlefield"]')!;
    return {
      inField: top !== null && battlefield.contains(top),
      destination: top?.closest("[data-play]") !== null,
      preview: top?.closest('[data-testid="card-preview"]') !== null,
    };
  });
  expect(topInfo.inField, `${label}: unit card sits in the battlefield after targeting`).toBe(true);
  expect(topInfo.destination, `${label}: no Play target covers the unit after targeting`).toBe(
    false,
  );
  expect(topInfo.preview, `${label}: no preview covers the unit after targeting`).toBe(false);

  const art = field.getByRole("button", { name: `Preview ${BATTLEFIELD}` });
  await expect(art).toBeVisible();
  // Timeout curto: arte coberta por unidades falha em segundos, não no limite do teste.
  if (mobile) await art.tap({ timeout: 5_000 });
  else await art.click({ timeout: 5_000 });
  const dialog = page.getByRole("dialog", { name: `${BATTLEFIELD}, large preview` });
  await expect(dialog).toBeVisible();
  await page.getByRole("button", { name: "Close preview" }).click();
  await expect(dialog).toHaveCount(0);
}

test("mobile: Play here on the crowded battlefield stays on top and plays in every phone shape, dark and light (#1078)", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "phone flow");
  test.setTimeout(180_000);
  test.info().annotations.push({
    type: "issue",
    description: "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/1078",
  });
  for (const shape of SHAPES.mobile) {
    await page.setViewportSize({ width: shape.width, height: shape.height });
    for (const theme of THEMES) {
      const label = `${shape.name}-${theme}`;
      await openCrowded(page, theme);
      await expectNoPageScroll(page, `${label} before`);
      await selectHiddenCard(page, true);
      const { button } = await expectPlayHereTopmost(page, label);
      await expectNoPageScroll(page, `${label} targeting`);
      await shot(page, `crowded-play-here-${label}`);
      // Keyboard focus reaches the same control.
      await button.focus();
      await expect(button).toBeFocused();
      await tapPlayHere(page, BATTLEFIELD, true);
      await expectAfterPlayAndInspectable(page, true, label);
      await expectNoPageScroll(page, `${label} after`);
      await shot(page, `crowded-after-play-${label}`);
    }
  }
});

test("desktop: Play here on the crowded battlefield stays on top and plays in dark and light (#1078)", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "desktop flow");
  test.setTimeout(180_000);
  test.info().annotations.push({
    type: "issue",
    description: "https://github.com/MarcoMonteiro94/riftbound-trainer/issues/1078",
  });
  for (const shape of SHAPES.desktop) {
    await page.setViewportSize({ width: shape.width, height: shape.height });
    for (const theme of THEMES) {
      const label = `${shape.name}-${theme}`;
      await openCrowded(page, theme);
      await expectNoPageScroll(page, `${label} before`);
      await selectHiddenCard(page, false);
      const { button } = await expectPlayHereTopmost(page, label);
      await shot(page, `crowded-play-here-${label}`);
      await button.focus();
      await expect(button).toBeFocused();
      // Keyboard activation plays too; the light pass keeps the mouse click proof.
      if (theme === "dark") await page.keyboard.press("Enter");
      else await tapPlayHere(page, BATTLEFIELD, false);
      await expectAfterPlayAndInspectable(page, false, label);
      await shot(page, `crowded-after-play-${label}`);
    }
  }
});

test("mobile: an empty battlefield still offers the same topmost Play here target (#1078)", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "phone flow");
  await page.goto("/practice?scenario=incinerate");
  await expect(page.getByTestId("match-table")).toBeVisible();
  await page
    .getByRole("list", { name: "Cards in your hand" })
    .locator("button[data-playable=true]")
    .first()
    .click();
  const destinations = page.locator('[data-area="battlefield"] button[aria-label^="Play here"]');
  await expect(destinations.first()).toBeVisible();
  const count = await destinations.count();
  expect(count).toBeGreaterThan(0);
  for (let index = 0; index < count; index++) {
    const destination = destinations.nth(index);
    const state = await destination.evaluate((el) => {
      const button = el as HTMLButtonElement;
      const rect = button.getBoundingClientRect();
      const top = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      return {
        width: rect.width,
        height: rect.height,
        self: top !== null && (top === button || button.contains(top)),
        name: button.getAttribute("aria-label") ?? "",
      };
    });
    expect(state.width).toBeGreaterThanOrEqual(44);
    expect(state.height).toBeGreaterThanOrEqual(44);
    expect(state.self, `${state.name}: takes its own tap on an empty field`).toBe(true);
    expect(state.name).toMatch(/^Play here: .+/);
  }
});
