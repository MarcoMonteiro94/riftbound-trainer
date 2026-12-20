import { expect, test, type Page } from "@playwright/test";
import {
  OVERLAY_THEMES,
  OVERLAY_VIEWPORTS,
  assertOverlay,
  resizeAndTheme,
  setOverlayTheme,
} from "./support/overlay-matrix";

// #1051: matriz de shell/rotas do site (UI/site). Medições determinísticas por
// rota × viewport × tema (sem leitura de PNG): zero overflow horizontal, heading
// principal visível, controles nomeados, e o preview de carta como dialog real.
// O estado logado tem receita em .claude/skills/verify-riftbound/features/ui-site.md
// e é coberto por login.spec.ts/cosmetics-1019.spec.ts (mock Supabase local).

const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

interface RouteCase {
  readonly path: string;
  readonly ready: string;
  readonly h1: RegExp;
  /** No celular/paisagem o título do board fica oculto no header por design. */
  readonly h1HiddenOnPhone?: boolean;
}

const ROUTES: readonly RouteCase[] = [
  { path: "/", ready: '[data-testid="landing"]', h1: /Riftbound Trainer/ },
  { path: "/play", ready: '[data-testid="play-hub"]', h1: /Choose your mode/ },
  { path: "/cards", ready: '[data-testid="card-grid"]', h1: /Card library/ },
  { path: "/decks", ready: "main", h1: /Decks/ },
  { path: "/decks/new", ready: '[data-testid="deck-editor"]', h1: /New deck/ },
  { path: "/decks/import", ready: '[data-testid="import-preview"]', h1: /Import list/ },
  { path: "/cosmetics", ready: '[data-testid="cosmetics-screen"]', h1: /Cosmetics/ },
  { path: "/online", ready: '[data-testid="online-hub"]', h1: /Play online/ },
  {
    path: "/practice?seed=1&vs=bot&setup=auto&first=p1",
    ready: '[data-testid="match-table"]',
    h1: /Practice/,
    h1HiddenOnPhone: true,
  },
  {
    path: "/tutorial",
    ready: '[data-testid="match-table"]',
    h1: /Practice|Tutorial/,
    h1HiddenOnPhone: true,
  },
  { path: "/offline", ready: '[data-testid="offline-page"]', h1: /offline/ },
];

async function serveImages(page: Page): Promise<void> {
  await page.route("**/_next/image*", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }),
  );
}

/** Mede a rota: overflow horizontal, heading principal e nomes acessíveis dos controles. */
async function auditRoute(page: Page) {
  return page.evaluate(() => {
    const doc = document.scrollingElement as HTMLElement;
    const visible = (el: Element) => {
      const r = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return (
        r.width > 0 &&
        r.height > 0 &&
        style.visibility !== "hidden" &&
        style.display !== "none" &&
        style.opacity !== "0"
      );
    };
    const accessibleName = (el: Element) =>
      (el.getAttribute("aria-label") ?? el.getAttribute("title") ?? el.textContent ?? "")
        .replace(/\s+/g, " ")
        .trim();
    const unnamed: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>(
      "button, a[href], input, select, textarea",
    )) {
      if (!visible(el)) continue;
      if (el.getAttribute("type") === "hidden") continue;
      const labelled =
        accessibleName(el).length > 0 ||
        (el.id !== "" && document.querySelector(`label[for="${CSS.escape(el.id)}"]`) !== null) ||
        el.closest("label") !== null ||
        (el.getAttribute("aria-labelledby") ?? "")
          .split(/\s+/)
          .some(
            (id) => id !== "" && (document.getElementById(id)?.textContent ?? "").trim() !== "",
          );
      if (!labelled) unnamed.push(el.outerHTML.slice(0, 120));
    }
    const h1s = [...document.querySelectorAll("h1")].filter(visible);
    return {
      overflowX: doc.scrollWidth - doc.clientWidth,
      overflowY: doc.scrollHeight - doc.clientHeight,
      scrollWidth: doc.scrollWidth,
      clientWidth: doc.clientWidth,
      h1: h1s.map((h) => (h.textContent ?? "").replace(/\s+/g, " ").trim()),
      unnamed,
      bodyText: (document.body.innerText ?? "").slice(0, 80),
    };
  });
}

for (const viewport of OVERLAY_VIEWPORTS) {
  test(`ui/site ${viewport.name}: todas as rotas em dark/light sem overflow e com ARIA básica`, async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "a matriz define os próprios viewports");
    test.setTimeout(240_000);
    await serveImages(page);
    const failures: string[] = [];
    for (const theme of OVERLAY_THEMES) {
      for (const route of ROUTES) {
        await resizeAndTheme(page, viewport, theme);
        await page.goto(route.path);
        await page.locator(route.ready).first().waitFor({ state: "visible", timeout: 20_000 });
        if (route.path === "/practice?seed=1&vs=bot&setup=auto&first=p1") {
          await page.getByTestId("mulligan").waitFor({ state: "visible", timeout: 10_000 });
        }
        if (route.path === "/cards") {
          await expect(page.getByTestId("card-tile").first()).toBeVisible();
        }
        const heading = page.locator("h1").filter({ hasText: route.h1 }).first();
        if (route.h1HiddenOnPhone && viewport.width < 900) {
          await expect(heading).toBeAttached({ timeout: 10_000 });
        } else {
          await expect(heading).toBeVisible({ timeout: 10_000 });
        }
        const audit = await auditRoute(page);
        const where = `${route.path} ${viewport.name} ${theme}`;
        if (audit.overflowX > 0)
          failures.push(`${where}: horizontal overflow ${audit.overflowX}px`);
        if (audit.unnamed.length > 0) {
          failures.push(`${where}: unnamed controls ${audit.unnamed.join(" | ")}`);
        }
      }
    }
    expect(failures, failures.join("\n")).toEqual([]);
    await testInfo.attach(`ui-site-${viewport.name}.json`, {
      body: JSON.stringify(
        { viewport, themes: OVERLAY_THEMES, routes: ROUTES.map((r) => r.path) },
        null,
        2,
      ),
      contentType: "application/json",
    });
  });
}

test("ui/site login: rota pública sem overflow e com ARIA básica em dark/light", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "a matriz define os próprios viewports");
  test.setTimeout(120_000);
  await page.context().clearCookies();
  await serveImages(page);
  const failures: string[] = [];
  for (const viewport of OVERLAY_VIEWPORTS) {
    for (const theme of OVERLAY_THEMES) {
      await resizeAndTheme(page, viewport, theme);
      await page.goto("/login");
      await page
        .locator('[data-testid="login-screen"]')
        .waitFor({ state: "visible", timeout: 20_000 });
      const heading = page
        .locator("h1")
        .filter({ hasText: /Sign in|Create account/ })
        .first();
      await expect(heading).toBeVisible({ timeout: 10_000 });
      const audit = await auditRoute(page);
      const where = `/login ${viewport.name} ${theme}`;
      if (audit.overflowX > 0) failures.push(`${where}: horizontal overflow ${audit.overflowX}px`);
      if (audit.unnamed.length > 0)
        failures.push(`${where}: unnamed controls ${audit.unnamed.join(" | ")}`);
    }
  }
  expect(failures, failures.join("\n")).toEqual([]);
});

test("ui/site: card preview em /cards é dialog topmost, com Close dentro do modal e foco preso", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "a matriz define os próprios viewports");
  test.setTimeout(180_000);
  await serveImages(page);
  for (const viewport of OVERLAY_VIEWPORTS) {
    for (const theme of OVERLAY_THEMES) {
      await resizeAndTheme(page, viewport, theme);
      await page.goto("/cards?q=Abandon");
      await setOverlayTheme(page, theme);
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      const trigger = page.getByRole("button", { name: "Preview Abandon", exact: true });
      await expect(trigger).toBeVisible();
      await trigger.click();
      const dialog = page.getByTestId("card-preview-backdrop");
      await expect(dialog).toBeVisible();
      const audit = await assertOverlay(page, {
        name: `/cards preview ${viewport.name} ${theme}`,
        root: '[data-testid="card-preview-backdrop"]',
        panel: '[data-testid="card-preview"]',
        dialog: '[data-testid="card-preview-backdrop"]',
        actions: ["Close preview"],
        allowOutsidePanel: ["Close preview"],
        modal: true,
        allowPageScroll: true,
        ignoreTargets:
          '[data-testid="card-preview"] [data-testid="card-preview-open"], [data-testid="add-to-deck-open"]',
      });
      await testInfo.attach(`cards-preview-${viewport.name}-${theme}.json`, {
        body: JSON.stringify(audit, null, 2),
        contentType: "application/json",
      });
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      await expect(trigger).toBeFocused();
    }
  }
});

// #1068 (fix de scroll lock/inert do preview em /cards): caso temporariamente
// fixme enquanto o fix não está na main; será reativado no rebase quando mergear.
test("ui/site: card preview bloqueia scroll do fundo e marca main inert (#1068)", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "a matriz define os próprios viewports");
  test.fixme(true, "aguardando #1068 (preview scroll lock/inert) — issue filha #1076");
  await serveImages(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/cards?q=Abandon");
  const trigger = page.getByRole("button", { name: "Preview Abandon", exact: true });
  await trigger.click();
  const dialog = page.getByTestId("card-preview-backdrop");
  await expect(dialog).toBeVisible();
  const state = await page.evaluate(() => {
    const main = document.querySelector<HTMLElement>("main");
    const doc = document.documentElement;
    const body = document.body;
    return {
      mainInert: main?.hasAttribute("inert") ?? null,
      mainAriaHidden: main?.getAttribute("aria-hidden") ?? null,
      htmlOverflow: getComputedStyle(doc).overflow,
      bodyOverflow: getComputedStyle(body).overflow,
    };
  });
  expect(state.mainInert).toBe(true);
  expect(state.mainAriaHidden).toBe("true");
  expect(state.htmlOverflow).toBe("hidden");
  expect(state.bodyOverflow).toBe("hidden");
  const before = await page.evaluate(() => window.scrollY);
  await page.mouse.move(200, 400);
  await page.mouse.wheel(0, 600);
  await page.waitForTimeout(100);
  expect(await page.evaluate(() => window.scrollY)).toBe(before);
});
