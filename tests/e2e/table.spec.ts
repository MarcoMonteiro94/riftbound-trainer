import { expect, test, type Page } from "@playwright/test";

const battlefield = (page: Page, name: string) =>
  page.getByRole("region", { name: `Battlefield ${name}` });

test.describe("/dev/table full board", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/dev/table?scenario=full-board");
    await expect(page.getByTestId("table")).toBeVisible();
  });

  test("each unit is on its battlefield with its Might and state in its name", async ({ page }) => {
    const held = battlefield(page, "Windswept Hillock");
    for (const name of [
      "Annie - Fiery, unit, cost 5, 4 Might, exhausted, Ganking",
      "Sai Scout, unit, cost 6, 5 Might, ready, 2 damage, Vision, Ganking",
      "Pouty Poro, unit, cost 2, 3 Might, ready, buffed, Deflect 1, Ganking",
      "Mystic Poro, unit, cost 2, 4 Might, ready, Vision, Ganking, Assault 2",
    ]) {
      await expect(held.getByRole("img", { name, exact: true })).toBeVisible();
    }
    const contested = battlefield(page, "Navori Fighting Pit");
    for (const name of [
      "Garen - Rugged, unit, cost 6, 5 Might, ready, Assault 2, Shield 2",
      "Vanguard Sergeant, unit, cost 4, 4 Might, exhausted",
      "Maddened Marauder, unit, cost 5, 4 Might, ready, 1 damage, Tank",
    ]) {
      await expect(contested.getByRole("img", { name, exact: true })).toBeVisible();
    }
    // No unit shows up on the other battlefield.
    await expect(held.getByRole("img", { name: /^Garen - Rugged/ })).toHaveCount(0);
    await expect(contested.getByRole("img", { name: /^Annie - Fiery/ })).toHaveCount(0);
    // Your own Facedown card shows, marked as facedown.
    await expect(
      held
        .getByRole("region", { name: /Facedown Zone/ })
        .getByRole("img", { name: "Gust, spell, cost 1, ready, Reaction, facedown", exact: true }),
    ).toBeVisible();
    // Stunned and Might below printed.
    const opponentBase = page.getByRole("region", { name: "Opponent's Base" });
    await expect(
      opponentBase.getByRole("img", {
        name: "Petty Officer, unit, cost 5, 5 Might, ready, stunned, Assault 1",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      opponentBase.getByRole("img", {
        name: "Dune Drake, unit, cost 5, 3 Might, ready",
        exact: true,
      }),
    ).toBeVisible();
    // The opponent's Facedown card stays hidden.
    await expect(
      contested
        .getByRole("region", { name: /Facedown Zone/ })
        .getByRole("img", { name: "Hidden card" }),
    ).toHaveCount(1);
  });

  test("the opponent's hand shows one card back per card in hand", async ({ page }) => {
    const hand = page.getByRole("region", { name: "Opponent's hand" });
    await expect(hand.getByRole("heading")).toHaveText("Opponent's hand · 11");
    await expect(hand.getByRole("img", { name: "Hidden card" })).toHaveCount(11);
    await expect(hand.locator('[data-hidden="true"]')).toHaveCount(11);
  });

  test("contested and controlled battlefields differ visually and in text", async ({ page }) => {
    const held = battlefield(page, "Windswept Hillock");
    const contested = battlefield(page, "Navori Fighting Pit");
    await expect(held.getByTestId("battlefield-status")).toHaveText("Controlled by you");
    await expect(contested.getByTestId("battlefield-status")).toHaveText("Contested");
    const borderOf = (locator: typeof held) =>
      locator.evaluate((el) => getComputedStyle(el).borderTopColor);
    expect(await borderOf(contested)).not.toBe(await borderOf(held));
    // Control is the corner colour on the controller's side (#508), not a text pill.
    await expect(held).toHaveAttribute("data-controller", "you");
    const corner = (locator: typeof held, side: "top" | "bottom") =>
      locator.evaluate(
        (el, name) => getComputedStyle(el).getPropertyValue(name).trim(),
        `--corner-${side}`,
      );
    expect(await corner(held, "bottom")).not.toBe(await corner(held, "top"));
  });

  test("the page never scrolls sideways and the hand overlaps without scrolling", async ({
    page,
  }) => {
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);

    const hand = page.getByRole("region", { name: "Your hand" }).getByRole("list");
    await expect(hand.getByRole("img")).toHaveCount(12);
    await expect(hand).toHaveCSS("overflow-x", "visible");
    const { scrollWidth, clientWidth } = await hand.evaluate((el) => ({
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
    }));
    expect(scrollWidth).toBeLessThanOrEqual(clientWidth + 1);
  });
});

test("the scenarios of the match controller render too", async ({ page }) => {
  await page.goto("/dev/table?scenario=main-phase");
  await expect(page.getByTestId("battlefield-status")).toHaveText(["Uncontrolled", "Uncontrolled"]);
  // An empty zone shows no placeholder text; "Empty" stays for screen readers (#508).
  const empty = page.getByRole("region", { name: "Your Base" }).getByText("Empty");
  await expect(empty).toHaveCount(1);
  expect((await empty.boundingBox())!.width).toBeLessThanOrEqual(1);
  await expect(page.getByRole("region", { name: "Your Champion Zone" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Opponent's Legend" })).toBeVisible();
});
