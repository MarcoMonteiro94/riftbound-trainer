import { expect, test } from "@playwright/test";

// #763: a Battlefield print that ships as a portrait file (the card turned 90° inside it)
// is drawn upright, on the board and in the large preview. Every image is served as a
// portrait 74x104 SVG, the shape of those prints.
const PORTRAIT = `<svg xmlns="http://www.w3.org/2000/svg" width="74" height="104"><rect width="74" height="104" fill="#357"/></svg>`;

test("#763: a portrait battlefield file is turned upright in the board art and the preview", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "hover, desktop only");
  await page.route("**/_next/image*", (route) =>
    route.fulfill({ status: 200, contentType: "image/svg+xml", body: PORTRAIT }),
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/practice?scenario=incinerate");
  const zone = page
    .locator('[data-area="battlefield"]')
    .filter({ has: page.getByRole("button", { name: /^Preview / }) })
    .first();
  const art = zone.getByRole("button", { name: /^Preview / });
  await expect(art.getByTestId("card-art-frame")).toHaveAttribute("data-turned", "true");
  await art.hover();
  const frame = page.getByTestId("card-preview").getByTestId("card-art-frame");
  await expect(frame).toHaveAttribute("data-turned", "true");
  // Turned, the image fills the landscape frame: its box is the frame's.
  const f = (await frame.boundingBox())!;
  const i = (await frame.locator("img").boundingBox())!;
  expect(f.width).toBeGreaterThan(f.height);
  expect(Math.abs(i.width - f.width)).toBeLessThan(2);
  expect(Math.abs(i.height - f.height)).toBeLessThan(2);
});
