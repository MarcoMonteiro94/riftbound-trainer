/**
 * #1307: login wall rígido. Sem sessão nenhuma área do site abre; só a lista
 * pública mínima responde. Varre todas as rotas do app e variantes de bypass
 * (extensões, barra final, maiúsculas, //, %2e, RSC e Next-Router-Prefetch),
 * cobre sessão inválida (cookie adulterado, vencido, Supabase fora do ar), o
 * Google no modo cadastro desligado, metadata/buscadores e as screenshots do
 * login nos cinco viewports em claro/escuro.
 */
import { mkdirSync, readdirSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { INVITE_ONLY_MESSAGE } from "../../src/lib/auth/errors";
import { MOCK_SUPABASE_URL } from "./support/auth-state";

test.use({ storageState: { cookies: [], origins: [] } });

const REDIRECTS = [301, 302, 303, 307, 308];
const MENU_MARKERS = [
  'data-testid="site-sidebar"',
  'data-testid="site-header"',
  'data-testid="mobile-tab-bar"',
  'data-testid="site-footer"',
  "shell-account",
  "shell-sign-out",
];
const DATA_MARKERS = [
  "Annie",
  "Incinerate",
  "Pouty Poro",
  "Vanguard Sergeant",
  "player@riftbound.gg",
];

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

function routeSegment(segment: string): string {
  if (!segment.startsWith("[") || !segment.endsWith("]")) return segment;
  if (segment === "[slug]") return "incinerate";
  if (segment === "[code]") return "ABCD2345";
  if (segment === "[id]") return "11111111-1111-4111-8111-111111111111";
  return "sample";
}

function discoverRoutes(): { readonly pages: string[]; readonly apis: string[] } {
  const appDir = path.join(process.cwd(), "src", "app");
  const pages: string[] = [];
  const apis: string[] = [];
  for (const file of walk(appDir)) {
    const base = path.basename(file);
    if (base !== "page.tsx" && base !== "route.ts") continue;
    const dir = path.relative(appDir, path.dirname(file));
    const segments =
      dir === ""
        ? []
        : dir
            .split(path.sep)
            .filter((segment) => !(segment.startsWith("(") && segment.endsWith(")")))
            .map(routeSegment);
    const route = `/${segments.join("/")}`;
    if (base === "page.tsx") pages.push(route);
    else if (route.startsWith("/api")) apis.push(route);
    else pages.push(route);
  }
  return { pages: pages.sort(), apis: apis.sort() };
}

const PUBLIC_PATHS = [
  "/login",
  "/auth/callback",
  "/readyz",
  "/version",
  "/sw.js",
  "/manifest.webmanifest",
  "/robots.txt",
  "/favicon.ico",
  "/icon.svg",
  "/apple-icon",
  "/icons/icon-192.png",
  "/icons/apple-touch-icon.png",
] as const;

function assertNoMenuOrData(text: string, where: string) {
  for (const marker of MENU_MARKERS) {
    expect(text, `${where}: menu marker ${marker}`).not.toContain(marker);
  }
  for (const marker of DATA_MARKERS) {
    expect(text, `${where}: data ${marker}`).not.toContain(marker);
  }
}

function assertPublicOrDenied(status: number, where: string) {
  expect(
    status === 401 || REDIRECTS.includes(status),
    `${where}: expected redirect or 401, got ${status}`,
  ).toBe(true);
}

test("minimal allowlist responds and the login page is neutral invite-only", async ({ page }) => {
  for (const pathname of PUBLIC_PATHS) {
    const response = await page.request.get(pathname, { maxRedirects: 0 });
    if (pathname === "/login") {
      expect(response.status(), pathname).toBe(200);
    } else if (pathname === "/auth/callback") {
      expect(response.status(), pathname).toBe(307);
      expect(response.headers()["location"]).toContain("/login?authError=missing_code");
    } else if (pathname === "/favicon.ico" || pathname === "/apple-icon") {
      // Allowed by the proxy even if no asset exists (404 is not an auth gate).
      expect(response.status(), pathname).not.toBe(401);
      expect(response.headers()["location"], pathname).toBeUndefined();
    } else if (pathname === "/readyz") {
      expect([200, 503], pathname).toContain(response.status());
    } else {
      expect(response.status(), pathname).toBe(200);
    }
  }

  const robots = await page.request.get("/robots.txt");
  expect(robots.status()).toBe(200);
  expect(await robots.text()).toMatch(/Disallow:\s*\//);

  await page.goto("/login");
  await expect(page.getByTestId("login-screen")).toBeVisible();
  await expect(page.getByTestId("login-invite-only")).toHaveText("Invite only");
  await expect(page.getByTestId("login-brand")).toContainText("RIFTBOUND");
  await expect(page.getByTestId("login-fan-notice")).toContainText("fan-made");
  await expect(page.getByTestId("login-fan-notice")).toContainText("not affiliated");
  await expect(page.getByTestId("login-email")).toBeVisible();
  await expect(page.getByTestId("login-password")).toBeVisible();
  await expect(page.getByTestId("login-submit")).toBeVisible();
  await expect(page.getByTestId("login-google")).toBeVisible();
  await expect(page.getByTestId("login-art")).toHaveCount(0);
  await expect(page.locator("img")).toHaveCount(0);
  await expect(page.getByRole("tablist")).toHaveCount(0);
  await expect(page.getByTestId("login-mode-create")).toHaveCount(0);
  await expect(page.getByTestId("login-switch")).toHaveCount(0);
  await expect(page.getByTestId("login-back")).toHaveCount(0);
  await expect(page.getByTestId("site-sidebar")).toHaveCount(0);
  await expect(page.getByTestId("site-header")).toHaveCount(0);
  await expect(page.getByTestId("site-footer")).toHaveCount(0);
  await expect(page.getByTestId("mobile-tab-bar")).toHaveCount(0);

  const robotsMeta = await page.locator('meta[name="robots"]').first().getAttribute("content");
  expect(robotsMeta).toContain("noindex");
  expect(robotsMeta).toContain("nofollow");
  await expect(page.locator('meta[property="og:image"]')).toHaveCount(0);
  await expect(page.locator('meta[name="twitter:image"]')).toHaveCount(0);
  await expect(page).toHaveTitle(/Sign in/);
  const description = await page
    .locator('meta[name="description"]')
    .first()
    .getAttribute("content");
  expect(description?.toLowerCase()).toContain("sign in");
  expect(description?.toLowerCase()).not.toMatch(/play matches|card game|deck/);

  await page.goto("/login?mode=create");
  await expect(page.getByRole("heading", { level: 1, name: "Sign in" })).toBeVisible();
  await expect(page.getByRole("tablist")).toHaveCount(0);
  await expect(page.getByTestId("login-mode-create")).toHaveCount(0);
  await expect(page.getByTestId("login-invite-only")).toHaveText("Invite only");
  expect(await page.getByTestId("login-screen").innerText()).not.toMatch(
    /create (an )?account|sign up|creating account|catalog|cards indexed|starter decks/i,
  );
});

test("guest sweep: every app route and bypass variant redirects to login or returns 401", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const { pages, apis } = discoverRoutes();
  const origin = test.info().project.use.baseURL as string;
  expect(pages.length).toBeGreaterThan(10);
  expect(apis.length).toBeGreaterThan(5);

  for (const route of pages) {
    if (
      route === "/login" ||
      route === "/auth/callback" ||
      route === "/readyz" ||
      route === "/version"
    )
      continue;
    const prefix = route === "/" ? "" : route;
    const variants: { path: string; extension?: boolean }[] =
      route === "/"
        ? [
            { path: "/" },
            { path: "/x.png", extension: true },
            { path: "/x.jpg", extension: true },
            { path: "/x.mp3", extension: true },
            { path: "//" },
            { path: "/%2e" },
          ]
        : [
            { path: route },
            { path: `${prefix}.png`, extension: true },
            { path: `${prefix}.jpg`, extension: true },
            { path: `${prefix}.mp3`, extension: true },
            { path: `${prefix}/x.png`, extension: true },
            { path: `${prefix}/x.jpg`, extension: true },
            { path: `${prefix}/x.mp3`, extension: true },
            { path: `${route}/` },
            { path: route.toUpperCase() },
            { path: `/${route}` },
            { path: `${prefix}/%2e` },
          ];
    for (const variant of variants) {
      const response = await page.request.get(`${origin}${variant.path}`, { maxRedirects: 0 });
      const where = `${route} variant ${variant.path}`;
      if (variant.extension) {
        expect(response.status(), where).toBe(401);
        expect(response.headers()["cache-control"], where).toBe("no-store");
      } else {
        assertPublicOrDenied(response.status(), where);
      }
      if (response.status() !== 401) {
        let current = response;
        let reachedLogin = false;
        for (let hop = 0; hop < 4; hop += 1) {
          if (current.status() === 401) break;
          const location = current.headers()["location"] ?? "";
          const locationUrl = new URL(location, origin);
          expect(locationUrl.origin, `${where} hop ${hop}`).toBe(origin);
          if (locationUrl.pathname === "/login") {
            reachedLogin = true;
            break;
          }
          current = await page.request.get(locationUrl.href, { maxRedirects: 0 });
          assertPublicOrDenied(current.status(), `${where} hop ${hop}`);
          assertNoMenuOrData(await current.text(), `${where} hop ${hop}`);
        }
        expect(
          reachedLogin || current.status() === 401,
          `${where} never reached login (last ${current.status()} ${current.headers()["location"] ?? ""})`,
        ).toBe(true);
      }
      assertNoMenuOrData(await response.text(), where);
    }

    for (const header of ["RSC", "Next-Router-Prefetch"] as const) {
      const response = await page.request.get(`${origin}${route}`, {
        maxRedirects: 0,
        headers: { [header]: "1" },
      });
      const where = `${route} ${header}`;
      assertPublicOrDenied(response.status(), where);
      if (response.status() !== 401) {
        const location = new URL(response.headers()["location"] ?? "", origin);
        expect(location.origin, where).toBe(origin);
        const safeRoot = route === "/cosmetics" && location.pathname === "/";
        expect(location.pathname === "/login" || safeRoot, where).toBe(true);
      }
      assertNoMenuOrData(await response.text(), where);
    }

    await page.goto(route).catch(() => undefined);
    await expect(page).toHaveURL((url) => url.pathname === "/login");
    if (route !== "/" && route !== "/cosmetics") {
      const next = new URL(page.url()).searchParams.get("next");
      expect(next, `${route} next`).toBe(route);
    }
    await expect(page.getByTestId("login-screen")).toBeVisible();
    await expect(page.getByTestId("site-sidebar")).toHaveCount(0);
    await expect(page.getByTestId("site-header")).toHaveCount(0);
    await expect(page.getByTestId("mobile-tab-bar")).toHaveCount(0);
    await expect(page.getByTestId("site-footer")).toHaveCount(0);
    assertNoMenuOrData(await page.content(), `html ${route}`);
  }

  const headerVariants: Record<string, string>[] = [
    {},
    { RSC: "1" },
    { "Next-Router-Prefetch": "1" },
  ];
  for (const route of apis) {
    for (const variant of [route, `${route}.png`, `${route}/x.jpg`]) {
      for (const headers of headerVariants) {
        const response = await page.request.get(`${origin}${variant}`, {
          maxRedirects: 0,
          headers,
        });
        const where = `api ${variant} ${JSON.stringify(headers)}`;
        expect(response.status(), where).toBe(401);
        expect(response.headers()["cache-control"], where).toBe("no-store");
        const text = await response.text();
        expect(text, where).toMatch(/unauthorized|not found/i);
        assertNoMenuOrData(text, where);
      }
    }
  }

  for (const pathname of [
    "/audio/theme.ogg",
    "/AUDIO/theme.ogg",
    "/cosmetics/playmats/playmat-fury.svg",
    "/COSMETICS/playmats/playmat-fury.svg",
    "/decks/a.png",
    "/cards/x.png",
    "/online/room/X.png",
    "/you/matches/x.png",
    "/opengraph-image",
    "/twitter-image",
    "/sitemap.xml",
    "/api/offline/assets",
  ]) {
    const response = await page.request.get(`${origin}${pathname}`, { maxRedirects: 0 });
    if (
      pathname.startsWith("/audio") ||
      pathname.startsWith("/AUDIO") ||
      pathname.startsWith("/cosmetics") ||
      pathname.startsWith("/COSMETICS") ||
      pathname.startsWith("/api/") ||
      /\.(png|jpg|mp3)$/i.test(pathname)
    ) {
      expect(response.status(), pathname).toBe(401);
      expect(response.headers()["location"], pathname).toBeUndefined();
      expect(response.headers()["cache-control"], pathname).toBe("no-store");
    } else {
      assertPublicOrDenied(response.status(), pathname);
    }
    assertNoMenuOrData(await response.text(), pathname);
  }
});

async function signIn(page: Page, email = "player@riftbound.gg") {
  await page.goto("/login");
  await page.getByTestId("login-email").fill(email);
  await page.getByTestId("login-password").fill("correcthorse");
  await page.getByTestId("login-submit").click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByTestId("shell-account")).toContainText(email);
}

async function tokenCookie(page: Page) {
  const cookies = await page.context().cookies();
  const cookie = cookies.find(
    (candidate) => candidate.name.startsWith("sb-") && candidate.name.includes("auth-token"),
  );
  expect(cookie).toBeDefined();
  return cookie!;
}

function decodeCookie(value: string): Record<string, unknown> {
  const raw = value.startsWith("base64-") ? value.slice("base64-".length) : value;
  return JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as Record<string, unknown>;
}

function encodeCookie(session: Record<string, unknown>): string {
  return `base64-${Buffer.from(JSON.stringify(session), "utf8").toString("base64url")}`;
}

async function replaceCookie(page: Page, cookie: Awaited<ReturnType<typeof tokenCookie>>) {
  await page.context().clearCookies();
  await page.context().addCookies([cookie]);
}

test("tampered, expired and offline-supabase sessions are treated as guests", async ({ page }) => {
  // Tampered cookie.
  await page.context().addCookies([
    {
      name: "sb-localhost-auth-token",
      value: "tampered-session-value",
      domain: "localhost",
      path: "/",
    },
  ]);
  let response = await page.request.get("/decks", { maxRedirects: 0 });
  assertPublicOrDenied(response.status(), "tampered page");
  await page.goto("/decks");
  await expect(page).toHaveURL(/\/login\?next=%2Fdecks$/);
  await expect(page.getByTestId("login-screen")).toBeVisible();
  response = await page.request.get("/api/cards");
  expect(response.status(), "tampered api").toBe(401);
  expect(await response.text()).not.toContain("Incinerate");
  await page.context().clearCookies();

  // Real session, then an expired/revoked access+refresh token pair.
  await signIn(page);
  const real = await tokenCookie(page);
  const expiredSession = decodeCookie(real.value);
  expiredSession.access_token = "expired-access-token";
  expiredSession.refresh_token = "expired-refresh-token";
  expiredSession.expires_at = Math.floor(Date.now() / 1000) - 3600;
  await replaceCookie(page, { ...real, value: encodeCookie(expiredSession) });
  await page.goto("/decks");
  await expect(page).toHaveURL(/\/login\?next=%2Fdecks$/);
  await expect(page.getByTestId("login-screen")).toBeVisible();
  expect((await page.request.get("/api/cards")).status(), "expired api").toBe(401);

  // Supabase Auth down for this token: fail closed as guest.
  await signIn(page);
  const downReal = await tokenCookie(page);
  const downSession = decodeCookie(downReal.value);
  downSession.access_token = "supabase-down-token";
  downSession.refresh_token = "down-refresh-token";
  downSession.expires_at = Math.floor(Date.now() / 1000) + 3600;
  await replaceCookie(page, { ...downReal, value: encodeCookie(downSession) });
  const downApi = await page.request.get("/api/cards");
  expect(downApi.status(), "down api").toBe(401);
  await page.goto("/decks");
  await expect(page).toHaveURL(/\/login\?next=%2Fdecks$/);
  await expect(page.getByTestId("login-screen")).toBeVisible();
  await expect(page.getByTestId("site-sidebar")).toHaveCount(0);
  assertNoMenuOrData(await page.content(), "supabase down page");
});

test("Google with signup disabled: invited account enters; non-invited returns with invite-only message", async ({
  page,
}) => {
  // Invited account (existing Google identity) still signs in with signup disabled.
  await page.goto("/login");
  await page.getByTestId("login-google").click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByTestId("shell-account")).toContainText("Google Player");
  const cookies = await page.context().cookies();
  expect(
    cookies.filter((cookie) => cookie.name.startsWith("sb-") && cookie.name.includes("auth-token")),
  ).not.toHaveLength(0);

  // Non-invited Google account: provider returns signup_disabled / Signups not allowed.
  const guestContext = await page
    .context()
    .browser()!
    .newContext({
      baseURL: test.info().project.use.baseURL as string,
    });
  try {
    const guest = await guestContext.newPage();
    await guestContext.addCookies([
      { name: "mock_google_mode", value: "signup_disabled", url: MOCK_SUPABASE_URL },
    ]);
    const before = (await (await fetch(`${MOCK_SUPABASE_URL}/test/state`)).json()) as {
      signupCalls: number;
    };
    await guest.goto("/login?next=%2Fdecks");
    await guest.getByTestId("login-google").click();
    await expect(guest).toHaveURL(/\/login\?authError=invite_only&next=%2Fdecks$/);
    const error = guest.getByTestId("login-auth-error");
    await expect(error).toBeVisible();
    await expect(error).toHaveAttribute("role", "alert");
    await expect(error).toHaveText(INVITE_ONLY_MESSAGE);
    const session = (await guestContext.cookies()).filter((cookie) =>
      /^sb-.+-auth-token(?:\.\d+)?$/.test(cookie.name),
    );
    expect(session).toHaveLength(0);
    await guest.goto("/decks");
    await expect(guest).toHaveURL(/\/login\?next=%2Fdecks$/);
    await expect(guest.getByTestId("login-screen")).toBeVisible();
    await expect(guest.getByTestId("site-sidebar")).toHaveCount(0);

    // The app never calls Supabase signup.
    await guest.goto("/login?mode=create");
    await expect(guest.getByTestId("login-invite-only")).toHaveText("Invite only");
    const after = (await (await fetch(`${MOCK_SUPABASE_URL}/test/state`)).json()) as {
      signupCalls: number;
    };
    expect(after.signupCalls - before.signupCalls).toBe(0);
  } finally {
    await guestContext.close();
  }
});

test("login screenshots at the five viewports in dark and light with only one centered card", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "the screenshots define their own viewports");
  test.setTimeout(180_000);
  const viewports = [
    { width: 1440, height: 900 },
    { width: 1024, height: 768 },
    { width: 844, height: 390 },
    { width: 390, height: 844 },
    { width: 360, height: 740 },
  ] as const;
  const outDir = path.join(process.cwd(), "test-results", "screenshots", "1307");
  mkdirSync(outDir, { recursive: true });

  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    for (const theme of ["dark", "light"] as const) {
      await page.goto("/login");
      await page.evaluate((nextTheme) => {
        document.documentElement.setAttribute("data-theme", nextTheme);
        try {
          window.localStorage.setItem("riftbound.theme", nextTheme);
        } catch {
          // Storage blocked: the attribute pins the theme for the screenshot.
        }
      }, theme);
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      await page.waitForTimeout(260);

      await expect(page.getByTestId("login-screen")).toBeVisible();
      await expect(page.getByRole("heading", { level: 1, name: "Sign in" })).toBeVisible();
      await expect(page.getByTestId("login-invite-only")).toHaveText("Invite only");
      await expect(page.getByTestId("login-fan-notice")).toBeVisible();

      const audit = await page.evaluate(() => {
        const card = document.querySelector<HTMLElement>('[data-testid="login-screen"] > section')!;
        const rect = card.getBoundingClientRect();
        const doc = document.scrollingElement as HTMLElement;
        const targets = [
          ...document.querySelectorAll<HTMLElement>(
            '[data-testid="login-screen"] button, [data-testid="login-screen"] label:has(input), [data-testid="login-screen"] input:not([type="checkbox"])',
          ),
        ]
          .filter((el) => {
            const style = getComputedStyle(el);
            const box = el.getBoundingClientRect();
            return (
              style.display !== "none" &&
              style.visibility !== "hidden" &&
              box.width > 0 &&
              box.height > 0
            );
          })
          .map((el) => {
            const box = el.getBoundingClientRect();
            return {
              label: (el.getAttribute("aria-label") || el.textContent || el.id || "").trim(),
              width: Math.round(box.width),
              height: Math.round(box.height),
            };
          });
        const clipped = [...document.querySelectorAll<HTMLElement>("h1, h2, p, button, label")]
          .filter((el) => {
            const style = getComputedStyle(el);
            const box = el.getBoundingClientRect();
            if (
              style.display === "none" ||
              style.visibility === "hidden" ||
              box.width === 0 ||
              box.height === 0
            ) {
              return false;
            }
            if (box.left < -1 || box.right > window.innerWidth + 1) return true;
            return el.scrollWidth > el.clientWidth + 1 && style.overflow !== "auto";
          })
          .map((el) => `${el.tagName}:${(el.textContent ?? "").trim().slice(0, 40)}`);
        const probe = document.createElement("div");
        probe.style.backgroundColor = "var(--color-primary)";
        probe.style.display = "none";
        document.body.append(probe);
        const primary = getComputedStyle(probe).backgroundColor;
        probe.remove();
        const goldButtons = [
          ...document.querySelectorAll<HTMLElement>('[data-testid="login-screen"] button'),
        ].filter((el) => {
          const style = getComputedStyle(el);
          const box = el.getBoundingClientRect();
          return (
            style.backgroundColor === primary &&
            style.display !== "none" &&
            box.width > 0 &&
            box.height > 0
          );
        }).length;
        return {
          overflowX: doc.scrollWidth - doc.clientWidth,
          overflowY: doc.scrollHeight - doc.clientHeight,
          cardCenterDelta: Math.abs(rect.left + rect.width / 2 - window.innerWidth / 2),
          cardWidth: Math.round(rect.width),
          targets,
          clipped,
          goldButtons,
          images: document.querySelectorAll('[data-testid="login-screen"] img').length,
        };
      });
      const where = `${viewport.width}x${viewport.height} ${theme}`;
      expect(audit.overflowX, `${where} overflowX`).toBeLessThanOrEqual(0);
      expect(audit.overflowY, `${where} overflowY`).toBeLessThanOrEqual(0);
      expect(audit.cardCenterDelta, `${where} column centered`).toBeLessThanOrEqual(2);
      expect(audit.cardWidth, `${where} single column`).toBeLessThanOrEqual(560);
      expect(audit.clipped, `${where} clipped`).toEqual([]);
      expect(audit.goldButtons, `${where} gold buttons`).toBeLessThanOrEqual(1);
      expect(audit.images, `${where} card art`).toBe(0);
      for (const target of audit.targets) {
        expect(target.width, `${where} ${target.label} width`).toBeGreaterThanOrEqual(44);
        expect(target.height, `${where} ${target.label} height`).toBeGreaterThanOrEqual(44);
      }

      const file = path.join(outDir, `login-${viewport.width}x${viewport.height}-${theme}.png`);
      await page.screenshot({ path: file });
      await testInfo.attach(`login-${viewport.width}x${viewport.height}-${theme}.png`, {
        path: file,
        contentType: "image/png",
      });
    }
  }
});

test("login at 844x390 aligns both fields with and without errors and uses the new copy (#1320)", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "defines its own viewport");
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto("/login");
  await expect(page.getByTestId("login-screen")).toBeVisible();
  await expect(page.getByTestId("login-screen")).not.toContainText("Local first");
  await expect(page.getByTestId("login-password")).toHaveAttribute("placeholder", "Your password");
  await expect(page.getByTestId("login-password")).not.toHaveAttribute(
    "placeholder",
    "At least 8 characters",
  );

  async function fieldTops() {
    const email = await page.getByTestId("login-email").boundingBox();
    const password = await page.getByTestId("login-password").boundingBox();
    expect(email).not.toBeNull();
    expect(password).not.toBeNull();
    const inputTops = { email: Math.round(email!.y), password: Math.round(password!.y) };
    const emailWrap = await page
      .getByTestId("login-email")
      .evaluate((el) => Math.round(el.parentElement!.parentElement!.getBoundingClientRect().top));
    const passwordWrap = await page
      .getByTestId("login-password")
      .evaluate((el) => Math.round(el.parentElement!.parentElement!.getBoundingClientRect().top));
    return { inputTops, fieldTops: { email: emailWrap, password: passwordWrap } };
  }

  const clean = await fieldTops();
  expect(clean.fieldTops.email).toBe(clean.fieldTops.password);
  expect(clean.inputTops.email).toBe(clean.inputTops.password);
  expect(
    await page.evaluate(
      () => document.scrollingElement!.scrollHeight - document.scrollingElement!.clientHeight,
    ),
  ).toBeLessThanOrEqual(0);

  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto("/login");
    const lines = await page.getByTestId("login-lead").evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return [...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.width));
    });
    expect(lines.length, `${viewport.width} lead lines`).toBeGreaterThanOrEqual(1);
    if (lines.length > 1) {
      expect(lines.at(-1)!, `${viewport.width} balanced last line`).toBeGreaterThanOrEqual(
        Math.max(...lines) * 0.5,
      );
    }
  }
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto("/login");

  await page.getByTestId("login-email").fill("not-an-email");
  await page.getByTestId("login-password").fill("short");
  await page.getByTestId("login-submit").click();
  await expect(page.getByTestId("login-email-error")).toBeVisible();
  await expect(page.getByTestId("login-password-error")).toBeVisible();
  const errored = await fieldTops();
  expect(errored.fieldTops.email).toBe(errored.fieldTops.password);
  expect(errored.inputTops.email).toBe(errored.inputTops.password);
  expect(
    await page.evaluate(
      () => document.scrollingElement!.scrollHeight - document.scrollingElement!.clientHeight,
    ),
  ).toBeLessThanOrEqual(0);
});
