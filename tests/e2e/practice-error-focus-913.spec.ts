import { expect, test, type Page } from "@playwright/test";

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

const activeHeading = (page: Page) =>
  page.evaluate(() => {
    const active = document.activeElement as HTMLElement | null;
    return {
      tag: active?.tagName ?? "",
      text: active?.textContent?.trim() ?? "",
      tabIndex: active?.getAttribute("tabindex") ?? "",
    };
  });

test("invalid seed error screen focuses its heading, announces the reason and has no horizontal scroll", async ({
  page,
}) => {
  await page.goto("/practice?seed=abc");
  const heading = page.getByRole("heading", { level: 1, name: "Can't start this match" });
  await expect(heading).toBeVisible();
  await expect.poll(async () => (await activeHeading(page)).text).toBe("Can't start this match");
  expect(await activeHeading(page)).toEqual({
    tag: "H1",
    text: "Can't start this match",
    tabIndex: "-1",
  });
  await expect(page.getByRole("alert").filter({ hasText: "not a whole number" })).toHaveText(
    'Seed "abc" is not a whole number from 0 to 4294967295.',
  );
  await expect(page.getByRole("link", { name: "New practice match" })).toHaveAttribute(
    "href",
    "/practice",
  );
  await expect(page.getByRole("link", { name: "Home" })).toHaveAttribute("href", "/");
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test("missing deck error screen focuses its heading and has no horizontal scroll", async ({
  page,
}) => {
  await page.goto("/practice?seed=4&p1=00000000-0000-4000-8000-000000000000&setup=auto");
  // With a database the reason is an alert under the heading; without one the
  // saved-deck notice carries role=status. Either screen must focus its heading.
  const heading = page.getByRole("heading", { level: 1 });
  await expect(heading).toBeVisible();
  const title = (await heading.textContent())?.trim() ?? "";
  expect(["Can't start this match", "Can't load this saved deck"]).toContain(title);
  await expect.poll(async () => (await activeHeading(page)).text).toBe(title);
  expect(await activeHeading(page)).toEqual({ tag: "H1", text: title, tabIndex: "-1" });
  if (title === "Can't start this match") {
    await expect(page.getByRole("alert").filter({ hasText: "Unknown deck" })).toBeVisible();
  } else {
    await expect(page.getByTestId("practice-decks-unavailable")).toBeVisible();
  }
  await expect(page.getByRole("link", { name: "New practice match" })).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});
