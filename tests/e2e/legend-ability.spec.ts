import { expect, test, type Page } from "@playwright/test";

const activate = (page: Page, name: string, text: string) =>
  page.getByRole("button", { name: `Activate: ${text} · ${name}` });
/** The tap on a card that opens its abilities (its toggle, or the Move toggle of a unit). */
const openCard = (page: Page, name: string) =>
  page.getByRole("button", { name: new RegExp(`^(Abilities of|Move) .*${name}`) }).first();

const VIEWPORTS = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "phone-portrait", width: 390, height: 844 },
  { name: "phone-landscape", width: 844, height: 390 },
] as const;

/** The pip is on the card, the page does not scroll and the popover stays inside the viewport. */
async function expectCalm(page: Page, viewport: { width: number; height: number }) {
  await expect(page.getByTestId("ability-pip").first()).toBeVisible();
  const scroll = await page.evaluate(() => ({
    x: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    y: document.documentElement.scrollHeight - document.documentElement.clientHeight,
  }));
  expect(scroll.x).toBeLessThanOrEqual(0);
  expect(scroll.y).toBeLessThanOrEqual(0);
  const popover = page.getByTestId("play-action");
  await expect(popover).toBeVisible();
  const box = (await popover.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
}

async function resolveChain(page: Page) {
  // The Empower goes on the chain: Pass Priority for both seats resolves it.
  const pass = page.getByRole("button", { name: /^Pass( Priority)?$|^Resolve/ });
  for (let attempt = 0; attempt < 4; attempt++) {
    if (
      !(await pass
        .first()
        .isVisible()
        .catch(() => false))
    )
      return;
    await pass.first().click();
  }
}

test("Diana's Legend activates from its popover in a showdown and adds Showdowns-only energy (#617)", async ({
  page,
}) => {
  await page.goto("/practice?scenario=diana-legend");
  const button = page.getByRole("button", {
    name: "Activate: Add 1 Energy. Spend this Energy only during showdowns. (Exhaust) · Diana - Scorn of the Moon",
  });
  await expect(button).toHaveCount(0);
  await openCard(page, "Diana").click();
  await expect(button).toBeVisible();
  await expect(button).toContainText("Activate");
  await button.click();
  await expect(button).toHaveCount(0);
  const runes = page.getByRole("region", { name: /: Runes$/ }).last();
  await expect(runes).toContainText("Showdowns only");
});

test("a unit and the Legend open their Empower with its cost in the popover and pay it (#617)", async ({
  page,
}) => {
  await page.goto("/practice?scenario=akali-empower");
  const unit = activate(page, "Akali - Deadly Weapon", "Empower (2 Energy, Fury)");
  const legend = activate(page, "Akali - Rogue Assassin", "Empower (3 Energy, Rainbow)");
  await expect(unit).toHaveCount(0);
  await expect(legend).toHaveCount(0);

  await openCard(page, "Akali - Deadly Weapon").click();
  await expect(unit).toContainText("Empower");
  await unit.click();
  await resolveChain(page);

  await openCard(page, "Akali - Rogue Assassin").click();
  await expect(legend).toContainText("Empower");
  await legend.click();
  await resolveChain(page);
  await expect(legend).toHaveCount(0);
});

for (const viewport of VIEWPORTS) {
  test(`ability pip and popover stay calm at ${viewport.name} ${viewport.width}x${viewport.height} (#617)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.goto("/practice?scenario=akali-empower");
    await openCard(page, "Akali - Rogue Assassin").click();
    await expectCalm(page, viewport);
    await openCard(page, "Akali - Deadly Weapon").click();
    await expectCalm(page, viewport);
  });
}
