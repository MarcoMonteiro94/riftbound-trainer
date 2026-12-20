import { expect, test, type Locator, type Page } from "@playwright/test";
import { openMenu } from "./helpers";

// #1069: P2 quick-wins from the #1039 UI audit.
// 1) /cards name links expose a >=44px hit area without touching the art button.
// 2) Disabled states stay legible (>=3:1) in light and dark.
// 3) /tutorial has its own h1 "Tutorial" and landmark label, keeping its metadata.
// 4) Home mobile featured cards close in equal rows, dark and light, 390/360.

const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

test.beforeEach(async ({ page }) => {
  await page.route("**/_next/image*", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }),
  );
});

async function setTheme(page: Page, theme: "dark" | "light") {
  await page.evaluate((next) => {
    document.documentElement.setAttribute("data-theme", next);
    try {
      localStorage.setItem("riftbound.theme", next);
    } catch {
      // storage blocked: the attribute still pins the theme.
    }
  }, theme);
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
  // Let the theme colour transitions settle before measuring contrast.
  await page.waitForTimeout(300);
}

/** Effective foreground/background contrast after compositing ancestor backgrounds. */
async function contrastOf(locator: Locator): Promise<{ ratio: number; fg: string; bg: string }> {
  await expect(locator).toBeVisible();
  return locator.evaluate((el) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const context = canvas.getContext("2d", { willReadFrequently: true })!;
    const rgba = (value: string) => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = "#000000";
      context.fillStyle = value;
      context.fillRect(0, 0, 1, 1);
      const [r = 0, g = 0, b = 0, a = 255] = context.getImageData(0, 0, 1, 1).data;
      return { r, g, b, a: a / 255 };
    };
    const layers: ReturnType<typeof rgba>[] = [];
    let node: Element | null = el;
    while (node !== null) {
      const layer = rgba(getComputedStyle(node).backgroundColor);
      if (layer.a > 0) layers.unshift(layer);
      node = node.parentElement;
    }
    let bg = { r: 255, g: 255, b: 255 };
    for (const layer of layers) {
      bg = {
        r: layer.r * layer.a + bg.r * (1 - layer.a),
        g: layer.g * layer.a + bg.g * (1 - layer.a),
        b: layer.b * layer.a + bg.b * (1 - layer.a),
      };
    }
    const fg = rgba(getComputedStyle(el).color);
    const fgRgb = {
      r: fg.r * fg.a + bg.r * (1 - fg.a),
      g: fg.g * fg.a + bg.g * (1 - fg.a),
      b: fg.b * fg.a + bg.b * (1 - fg.a),
    };
    const lum = (c: { r: number; g: number; b: number }) => {
      const channels = [c.r, c.g, c.b].map((value) => {
        const v = value / 255;
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!;
    };
    const la = lum(fgRgb);
    const lb = lum(bg);
    const hex = (c: { r: number; g: number; b: number }) =>
      "#" + [c.r, c.g, c.b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
    return {
      ratio: (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05),
      fg: hex(fgRgb),
      bg: hex(bg),
    };
  });
}

async function expectDisabledContrast(locator: Locator, label: string) {
  const measured = await contrastOf(locator);
  test.info().annotations.push({
    type: "contrast",
    description: `${label}: ${measured.ratio.toFixed(2)}:1 (${measured.fg} on ${measured.bg})`,
  });
  expect(
    measured.ratio,
    `${label}: ${measured.fg} on ${measured.bg} = ${measured.ratio.toFixed(2)}:1`,
  ).toBeGreaterThanOrEqual(3);
}

interface CardLinkHit {
  readonly name: string;
  readonly hitWidth: number;
  readonly hitHeight: number;
  readonly afterContent: string;
}

async function cardLinkHits(page: Page): Promise<CardLinkHit[]> {
  return page.locator('a[data-testid="card-link"]').evaluateAll((els) =>
    els
      .filter((el) => el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }))
      .map((el) => {
        const rect = el.getBoundingClientRect();
        const after = getComputedStyle(el, "::after");
        return {
          name: (el.textContent ?? "").trim(),
          hitWidth: Math.max(rect.width, Number.parseFloat(after.width) || 0),
          hitHeight: Math.max(rect.height, Number.parseFloat(after.height) || 0),
          afterContent: after.content,
        };
      }),
  );
}

test("cards: name links expose a 44px hit area without covering the art button (#1069)", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "the spec sets its own viewports");
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
  ] as const) {
    await page.setViewportSize(viewport);
    for (const theme of ["dark", "light"] as const) {
      await page.goto("/cards?q=Abandon");
      await setTheme(page, theme);
      await expect(page.getByTestId("card-tile").first()).toBeVisible();
      const hits = await cardLinkHits(page);
      expect(hits.length, `${viewport.width} ${theme}: card links`).toBeGreaterThan(0);
      for (const hit of hits) {
        const label = `${viewport.width} ${theme} "${hit.name}"`;
        expect(hit.afterContent, `${label} ::after`).not.toBe("none");
        expect(hit.hitWidth, `${label} hit width`).toBeGreaterThanOrEqual(44);
        expect(hit.hitHeight, `${label} hit height`).toBeGreaterThanOrEqual(44);
      }
    }
  }

  // Real clicking: the expanded area navigates; the art button still opens the preview.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/cards?q=Abandon");
  const tile = page.getByTestId("card-tile").first();
  await expect(tile).toBeVisible();
  const link = tile.getByTestId("card-link");
  const linkBox = (await link.boundingBox())!;
  const artBox = (await tile.getByRole("button", { name: /^Preview / }).boundingBox())!;
  expect(linkBox.y, "the name hit area starts below the art").toBeGreaterThanOrEqual(
    artBox.y + artBox.height,
  );
  // Click below the text but inside the 44px hit area.
  await page.mouse.click(linkBox.x + linkBox.width / 2, linkBox.y + 38);
  await expect(page).toHaveURL(/\/cards\/abandon$/);

  await page.goto("/cards?q=Abandon");
  await expect(tile).toBeVisible();
  const art = tile.getByRole("button", { name: /^Preview / });
  const artRect = (await art.boundingBox())!;
  await page.mouse.click(artRect.x + artRect.width / 2, artRect.y + artRect.height - 2);
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page).toHaveURL(/\/cards\?q=Abandon$/);
});

test.describe("login disabled contrast (guest)", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("login disabled submit reaches 3:1 in dark and light (#1069)", async ({ page }) => {
    for (const theme of ["dark", "light"] as const) {
      await page.goto("/login");
      await setTheme(page, theme);
      const submit = page.getByTestId("login-submit");
      await expect(submit).toBeDisabled();
      await expectDisabledContrast(submit, `${theme} login Sign in`);
      await page.getByTestId("login-mode-create").click();
      await expect(submit).toBeDisabled();
      await expect(submit).toContainText("Create account");
      await expectDisabledContrast(submit, `${theme} login Create account`);
    }
  });
});

test("disabled states reach 3:1 in dark and light on every affected screen (#1069)", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "the spec sets its own viewports");
  test.setTimeout(120_000);
  await page.addInitScript(() => {
    try {
      localStorage.removeItem("riftbound.tutorial.progress");
      localStorage.removeItem("riftbound.tutorial.done");
    } catch {
      // storage blocked: the tutorial still starts fresh in this context.
    }
  });
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
  ] as const) {
    await page.setViewportSize(viewport);
    for (const theme of ["dark", "light"] as const) {
      const where = `${viewport.width} ${theme}`;

      await page.goto("/decks/new");
      await setTheme(page, theme);
      await expect(page.getByTestId("deck-editor")).toBeVisible();
      await expectDisabledContrast(page.getByTestId("save-button"), `${where} Save deck`);
      await expectDisabledContrast(page.getByTestId("play-cta"), `${where} Play in practice`);

      await page.goto("/decks/import");
      await setTheme(page, theme);
      await expect(page.getByTestId("import-save")).toBeVisible();
      const saveImport = page.getByTestId("import-save").getByRole("button", {
        name: "Save deck",
      });
      await expect(saveImport).toHaveAttribute("aria-disabled", "true");
      await expectDisabledContrast(saveImport, `${where} Import Save deck`);

      await page.goto("/practice?scenario=main-three-runes");
      await setTheme(page, theme);
      await expect(page.getByTestId("match-table")).toBeVisible();
      await openMenu(page);
      const undo = page.getByRole("button", { name: "Undo", exact: true });
      const redo = page.getByRole("button", { name: "Redo", exact: true });
      await expect(undo).toBeDisabled();
      await expect(redo).toBeDisabled();
      await expectDisabledContrast(undo, `${where} Undo`);
      await expectDisabledContrast(redo, `${where} Redo`);

      await page.goto("/tutorial");
      await setTheme(page, theme);
      await expect(page.getByTestId("match-table")).toBeVisible();
      await page.getByTestId("mulligan").getByRole("button", { name: "Keep hand" }).click();
      await page.getByTestId("ready-to-start").getByRole("button", { name: "Start game" }).click();
      const chainAction = page.getByTestId("chain-action");
      await expect(chainAction).toBeDisabled();
      await expectDisabledContrast(chainAction, `${where} Tutorial End Turn`);
    }
  }
});

test("tutorial has its own h1 and landmark label, keeping its metadata (#1069)", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "the spec sets its own viewports");
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
  ] as const) {
    await page.setViewportSize(viewport);
    await page.goto("/tutorial");
    await expect(page.getByTestId("match-table")).toBeVisible();
    await expect(page).toHaveTitle("Tutorial · Riftbound Trainer");
    const heading = page.getByRole("heading", { level: 1, name: "Tutorial", exact: true });
    await expect(heading).toHaveCount(1);
    await expect(heading).toBeAttached();
    await expect(
      page.getByRole("heading", { level: 1, name: "Practice", exact: true }),
    ).toHaveCount(0);
    await expect(page.getByRole("main", { name: "Tutorial" })).toBeVisible();
    if (viewport.width === 1440) await expect(heading).toBeVisible();
  }

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/practice?seed=1&vs=bot&setup=auto&first=p1");
  await expect(page.getByTestId("mulligan")).toBeVisible();
  await expect(
    page.getByRole("heading", { level: 1, name: "Practice", exact: true }),
  ).toBeVisible();
});

test("home mobile featured cards close in equal rows in dark and light (#1069)", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "the spec sets its own viewports");
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 360, height: 740 },
    { width: 1440, height: 900 },
  ] as const) {
    await page.setViewportSize(viewport);
    for (const theme of ["dark", "light"] as const) {
      await page.goto("/");
      await setTheme(page, theme);
      const cards = page.getByTestId("landing-featured-card");
      await expect(cards).toHaveCount(6);
      await cards.first().scrollIntoViewIfNeeded();
      const metrics = await cards.evaluateAll((els) =>
        els.map((el) => {
          const rect = el.getBoundingClientRect();
          const spans = [...el.querySelectorAll("span")];
          const meta = spans[spans.length - 1] as HTMLElement | undefined;
          const nameEl = spans[spans.length - 2] as HTMLElement | undefined;
          return {
            top: rect.top,
            bottom: rect.bottom,
            height: rect.height,
            clipped:
              el.scrollHeight > el.clientHeight + 1 ||
              el.scrollWidth > el.clientWidth + 1 ||
              (nameEl !== undefined && nameEl.scrollWidth > nameEl.clientWidth + 1) ||
              (meta !== undefined && meta.scrollWidth > meta.clientWidth + 1),
            name: el.getAttribute("data-card-name"),
          };
        }),
      );
      const where = `${viewport.width}x${viewport.height} ${theme}`;
      const heights = metrics.map((metric) => metric.height);
      const spread = Math.max(...heights) - Math.min(...heights);
      test.info().annotations.push({
        type: "grid",
        description: `${where}: heights ${heights.map((h) => h.toFixed(1)).join(", ")} (spread ${spread.toFixed(1)})`,
      });
      expect(spread, `${where} row height spread`).toBeLessThanOrEqual(0.5);
      for (const metric of metrics) {
        expect(metric.clipped, `${where} ${metric.name} clipped`).toBe(false);
      }
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `${where} horizontal overflow`).toBeLessThanOrEqual(0);
    }
  }
});
