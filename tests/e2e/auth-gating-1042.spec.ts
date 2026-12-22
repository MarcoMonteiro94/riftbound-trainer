import { expect, test } from "@playwright/test";
import { AUTH_STATE_PATH } from "./support/auth-state";
import { COSMETICS_ENABLED } from "../../src/lib/cosmetics";

// Este arquivo testa o allowlist público e os guards de visitante (#1042).
test.use({ storageState: { cookies: [], origins: [] } });

const REDIRECTS = [301, 302, 303, 307, 308];

test("public allowlist is reachable without a session and / lands on the login wall", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByTestId("login-screen")).toBeVisible();
  await expect(page.getByTestId("login-invite-only")).toHaveText("Invite only");
  await expect(page.getByTestId("login-guest")).toHaveCount(0);
  await expect(page.getByTestId("site-sidebar")).toHaveCount(0);

  for (const path of [
    "/login",
    "/manifest.webmanifest",
    "/sw.js",
    "/robots.txt",
    "/icon.svg",
    "/icons/icon-192.png",
  ]) {
    const response = await page.context().request.get(path);
    expect(response.status(), path).not.toBe(401);
    expect(response.status(), path).toBeLessThan(400);
  }
  const assets = await page.context().request.get("/api/offline/assets");
  expect(assets.status()).toBe(401);
});

test("protected pages redirect guests to /login?next=<path+query> and keep the query", async ({
  page,
  context,
}) => {
  const protectedPages = [
    "/play",
    "/practice?seed=1&vs=hotseat",
    "/online",
    "/online/room/ABCD2345",
    "/online/watch/ABCD2345",
    "/decks",
    "/decks/new",
    "/decks/import",
    "/cards",
    "/cards/incinerate",
    ...(COSMETICS_ENABLED ? ["/cosmetics"] : []),
    "/tutorial",
    "/offline",
    "/account",
    "/dev/table",
    "/boundary-test",
  ];
  for (const path of protectedPages) {
    const response = await context.request.get(path, { maxRedirects: 0 });
    expect(REDIRECTS, `${path} status`).toContain(response.status());
    const location = new URL(response.headers()["location"]!, response.url());
    expect(location.pathname, `${path} login path`).toBe("/login");
    expect(location.searchParams.get("next"), `${path} next`).toBe(path);
  }

  await page.goto("/practice?seed=1&vs=hotseat");
  await expect(page).toHaveURL(/\/login\?next=%2Fpractice%3Fseed%3D1%26vs%3Dhotseat$/);
  await expect(page.getByTestId("login-screen")).toBeVisible();
  await expect(page.getByTestId("match-table")).toHaveCount(0);
});

test("protected APIs return 401 JSON without a session and leak no catalog data", async ({
  page,
}) => {
  for (const path of [
    "/api/cards",
    "/api/cards/details?name=Incinerate",
    "/api/decks/catalog?legend=Annie%20-%20Dark%20Child&slot=main",
    "/api/offline/catalog",
    "/api/offline/pack?p1=annie&p2=garen",
  ]) {
    const response = await page.context().request.get(path);
    expect(response.status(), path).toBe(401);
    expect(response.headers()["cache-control"], path).toBe("no-store");
    const body = await response.text();
    expect(body, path).toMatch(/unauthorized/);
    expect(body, path).not.toContain("Incinerate");
    expect(body, path).not.toContain("Annie");
  }
});

test("a tampered session cookie is never trusted for pages or APIs", async ({ page, context }) => {
  await context.addCookies([
    {
      name: "sb-localhost-auth-token",
      value: "tampered-session-value",
      domain: "localhost",
      path: "/",
    },
  ]);
  const pageResponse = await context.request.get("/decks", { maxRedirects: 0 });
  expect(REDIRECTS).toContain(pageResponse.status());
  expect(pageResponse.headers()["location"]).toContain("/login?next=%2Fdecks");
  const apiResponse = await context.request.get("/api/cards");
  expect(apiResponse.status()).toBe(401);
  await page.goto("/cards");
  await expect(page).toHaveURL(/\/login\?next=%2Fcards$/);
  await expect(page.getByTestId("login-screen")).toBeVisible();
});

test("login returns to the next protected path, logout clears the session and re-gates", async ({
  page,
}, testInfo) => {
  await page.goto("/decks/new?from=test");
  await expect(page).toHaveURL(/\/login\?next=%2Fdecks%2Fnew%3Ffrom%3Dtest$/);
  await page.getByTestId("login-email").fill("player@riftbound.gg");
  await page.getByTestId("login-password").fill("correcthorse");
  await page.getByTestId("login-submit").click();
  await expect(page).toHaveURL(/\/decks\/new\?from=test$/);
  await expect(page.getByTestId("deck-editor")).toBeVisible();

  await page.goto("/account");
  await expect(page.getByTestId("account-screen")).toBeVisible();
  await page.getByTestId("account-sign-out").click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByTestId("login-screen")).toBeVisible();
  const cookies = await page.context().cookies();
  expect(
    cookies.filter((cookie) => cookie.name.startsWith("sb-") && cookie.name.includes("auth-token")),
  ).toHaveLength(0);
  await page.goto("/decks");
  await expect(page).toHaveURL(/\/login\?next=%2Fdecks$/);
  expect(testInfo.project.name).toBeTruthy();
});

test("a signed-in visitor is redirected away from /login to next or home and reaches /account", async ({
  browser,
}) => {
  const context = await browser.newContext({ storageState: AUTH_STATE_PATH });
  const page = await context.newPage();
  try {
    await page.goto("/login?next=%2Fdecks");
    await expect(page).toHaveURL(/\/decks$/);
    await page.goto("/login");
    await expect(page).toHaveURL(/\/$/);
    await page.goto("/account");
    await expect(page.getByTestId("account-screen")).toBeVisible();
    await expect(page.getByTestId("account-screen")).toContainText("player@riftbound.gg");
  } finally {
    await context.close();
  }
});

test("guest PWA never serves cached protected routes or APIs offline", async ({
  page,
  context,
}) => {
  test.setTimeout(60_000);
  await page.addInitScript(() => {
    (window as Window & { __RIFTBOUND_E2E_SW__?: boolean }).__RIFTBOUND_E2E_SW__ = true;
  });
  await page.goto("/login", { waitUntil: "networkidle" });
  await page.waitForFunction(async () => {
    if (!("serviceWorker" in navigator)) return false;
    const registration = await navigator.serviceWorker.ready;
    return (
      registration.active?.state === "activated" && navigator.serviceWorker.controller !== null
    );
  });
  const shellHasPlay = () =>
    page.evaluate(async () => {
      const origin = window.location.origin;
      const names = await caches.keys();
      for (const name of names) {
        const cache = await caches.open(name);
        if (await cache.match(`${origin}/play`)) return true;
      }
      return false;
    });
  await expect.poll(shellHasPlay, { timeout: 10_000 }).toBe(false);

  await context.setOffline(true);
  await page.goto("/play?seed=1");
  await expect(page).toHaveURL(/\/login\?next=%2Fplay%3Fseed%3D1$/);
  await expect(page.getByTestId("login-screen")).toBeVisible();
  await page.goto("/");
  await expect(page).toHaveURL(/\/login(\?next=%2F)?$/);
  await expect(page.getByTestId("login-screen")).toBeVisible();
  await expect(page.getByTestId("site-sidebar")).toHaveCount(0);
  const api = await page.evaluate(async () => {
    const response = await fetch("/api/cards");
    return { status: response.status, body: await response.text() };
  });
  expect(api.status).toBe(401);
  expect(api.body).toContain("unauthorized");
  expect(api.body).not.toContain("Incinerate");
});
