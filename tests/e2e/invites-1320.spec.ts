/**
 * E2E dos convites por link (#1320) contra o Next de produção e o mock local
 * do GoTrue/Supabase (cadastro desligado, chave secreta falsa no servidor).
 * Cobre: admin cria/copia, amigo entra com Google e cai na home, Joined,
 * link usado/inexistente/vencido/cancelado com a mesma resposta, GET sem
 * consumir, e-mail que já tem conta não gasta o convite, cancelar remove o
 * usuário criado que nunca entrou, não-admin barrado, e as imagens de
 * /account e /invite/<token> em 1440x900 e 390x844 (claro/escuro).
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import postgres from "postgres";
import { INVITE_ONLY_MESSAGE } from "../../src/lib/auth/errors";
import { AUTH_STATE_PATHS, MOCK_SUPABASE_URL } from "./support/auth-state";

test.describe.configure({ mode: "serial" });

const GUEST_STATE = { cookies: [], origins: [] } as const;
const ADMIN_CREATOR_ID = "99999999-9999-4999-8999-999999999999";

function uniqueEmail(prefix: string): string {
  return `${prefix}-${randomUUID().slice(0, 8)}@riftbound.gg`;
}

function googleNameFor(email: string): string {
  const local = email.split("@")[0] ?? "player";
  return local
    .split(/[._-]+/)
    .filter(Boolean)
    .map((part) => (part[0]?.toUpperCase() ?? "") + part.slice(1))
    .join(" ");
}

function randomInviteToken(): string {
  return randomBytes(32).toString("base64url");
}

function inviteToken(link: string): string {
  const segments = new URL(link).pathname.split("/").filter(Boolean);
  return segments[segments.length - 1] ?? "";
}

function baseUrl(): string {
  return test.info().project.use.baseURL as string;
}

async function newContext(
  browser: Browser,
  storageState: typeof GUEST_STATE | string = GUEST_STATE,
): Promise<BrowserContext> {
  return browser.newContext({ baseURL: baseUrl(), storageState: storageState as never });
}

async function createInvite(admin: Page, label: string): Promise<string> {
  await admin.goto("/account");
  await expect(admin.getByTestId("invite-section")).toBeVisible();
  await admin.getByTestId("invite-label").fill(label);
  await admin.getByTestId("invite-create").click();
  await expect(admin.getByTestId("invite-created")).toBeVisible();
  const link = await admin.getByTestId("invite-link").inputValue();
  expect(link).toMatch(/^http:\/\/[^/]+\/invite\/[A-Za-z0-9_-]{43}$/);
  return link;
}

async function inviteItem(admin: Page, label: string) {
  return admin.getByTestId("invite-item").filter({ hasText: label });
}

async function withSql<T>(fn: (sql: postgres.Sql) => Promise<T>): Promise<T> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is required for invites E2E");
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    return await fn(sql);
  } finally {
    await sql.end();
  }
}

async function clearInvites(): Promise<void> {
  await withSql((sql) => sql`truncate table account_invites`);
}

async function seedInvite(
  token: string,
  fields: {
    readonly label: string;
    readonly createdAt: Date;
    readonly expiresAt: Date;
    readonly joinedAt?: Date;
    readonly canceledAt?: Date;
  },
): Promise<void> {
  const hash = createHash("sha256").update(token, "utf8").digest("hex");
  await withSql(
    (sql) => sql`
      insert into account_invites (
        id, token_hash, label, created_by, expires_at, joined_at, canceled_at, created_at, updated_at
      ) values (
        ${randomUUID()}, ${hash}, ${fields.label}, ${ADMIN_CREATOR_ID}, ${fields.expiresAt},
        ${fields.joinedAt ?? null}, ${fields.canceledAt ?? null}, ${fields.createdAt}, ${fields.createdAt}
      )
    `,
  );
}

const DAY_MS = 24 * 60 * 60 * 1000;

async function setTheme(page: Page, theme: "dark" | "light"): Promise<void> {
  await page.evaluate((next) => {
    document.documentElement.setAttribute("data-theme", next);
    try {
      window.localStorage.setItem("riftbound.theme", next);
    } catch {
      // Storage blocked: the attribute pins the theme for the screenshot.
    }
  }, theme);
  await page.waitForTimeout(120);
}

test("admin creates and copies a link; friend joins with Google; invite becomes Joined; link is used up", async ({
  page: admin,
  browser,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "invite flows run once on desktop");
  test.setTimeout(180_000);
  const label = `Ana ${randomUUID().slice(0, 6)}`;
  const link = await createInvite(admin, label);
  const token = inviteToken(link);

  const origin = new URL(baseUrl()).origin;
  await admin.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin });
  const createdBox = admin.getByTestId("invite-created");
  const beforeCopy = await createdBox.boundingBox();
  expect(beforeCopy, "link box visible").not.toBeNull();
  expect(beforeCopy!.height, "no reserved empty status line").toBeLessThanOrEqual(72);
  await admin.getByTestId("invite-copy").click();
  await expect(admin.getByTestId("invite-copy-status")).toHaveText("Link copied.");
  await expect(admin.getByTestId("invite-copy")).toContainText("Copied");
  const afterCopy = await createdBox.boundingBox();
  expect(
    Math.round(afterCopy!.height),
    "link box height does not jump when Link copied. appears",
  ).toBe(Math.round(beforeCopy!.height));
  expect(await admin.evaluate(() => navigator.clipboard.readText())).toBe(link);

  const guestContext = await newContext(browser);
  const guest = await guestContext.newPage();
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const response = await guest.goto(link);
    if (attempt === 0) {
      expect(response?.headers()["cache-control"]).toContain("no-store");
      expect(response?.headers()["referrer-policy"]).toBe("no-referrer");
      expect(response?.headers()["x-robots-tag"]).toContain("noindex");
    }
    await expect(guest.getByTestId("invite-screen")).toBeVisible();
    await expect(guest.getByTestId("invite-email")).toBeVisible();
    await expect(guest.getByTestId("invite-google")).toContainText("Continue with Google");
    await expect(guest.getByTestId("site-sidebar")).toHaveCount(0);
    await expect(guest.getByTestId("site-header")).toHaveCount(0);
    await expect(guest.getByTestId("mobile-tab-bar")).toHaveCount(0);
    await expect(guest.getByTestId("site-footer")).toHaveCount(0);
  }
  const listResponse = await admin.request.get("/api/invites");
  expect(listResponse.status()).toBe(200);
  const listBody = (await listResponse.json()) as {
    invites: { label: string; status: string }[];
  };
  expect(listBody.invites.find((item) => item.label === label)?.status).toBe("waiting");

  const email = uniqueEmail("friend");
  const expectedName = googleNameFor(email);
  await guest.getByTestId("invite-email").fill(email);
  await guest.getByTestId("invite-google").click();
  await expect(guest).toHaveURL((url) => url.pathname === "/", { timeout: 30_000 });
  await expect(guest.getByTestId("shell-account")).toContainText(expectedName);
  await expect(guest.getByTestId("shell-account")).toContainText(email);

  await guest.goto("/account");
  await expect(guest.getByTestId("account-screen")).toBeVisible();
  await expect(guest.getByTestId("account-screen")).toContainText(expectedName);

  await admin.goto("/account");
  const item = await inviteItem(admin, label);
  await expect(item).toBeVisible();
  await expect(item).toContainText("Joined");
  await expect(item).toHaveAttribute("data-status", "joined");
  await expect(item.getByTestId("invite-cancel")).toHaveCount(0);
  await expect(admin.getByTestId("invite-created")).toHaveCount(0);
  await expect(admin.getByTestId("invite-copy")).toHaveCount(0);

  const freshContext = await newContext(browser);
  const fresh = await freshContext.newPage();
  await fresh.goto(link);
  await expect(fresh).toHaveURL(new URL("/login", baseUrl()).toString());
  await expect(fresh.getByTestId("login-screen")).toBeVisible();
  await expect(fresh.getByTestId("invite-screen")).toHaveCount(0);
  await freshContext.close();
  await guestContext.close();
  expect(token).toHaveLength(43);
});

test("email that already has an account does not create another user nor spend the invite", async ({
  page: admin,
  browser,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "invite flows run once on desktop");
  test.setTimeout(120_000);
  const label = `Existing ${randomUUID().slice(0, 6)}`;
  const link = await createInvite(admin, label);

  const guestContext = await newContext(browser);
  const guest = await guestContext.newPage();
  await guest.goto(link);
  await guest.getByTestId("invite-email").fill("player@riftbound.gg");
  await guest.getByTestId("invite-google").click();
  await expect(guest).toHaveURL(new URL("/login", baseUrl()).toString());
  await expect(guest.getByTestId("login-screen")).toBeVisible();
  expect(new URL(guest.url()).search).toBe("");

  await admin.goto("/account");
  const item = await inviteItem(admin, label);
  await expect(item).toBeVisible();
  await expect(item).toHaveAttribute("data-status", "waiting");
  await expect(item).toContainText("Waiting");

  const email = uniqueEmail("not-taken");
  await guest.goto(link);
  await guest.getByTestId("invite-email").fill(email);
  await guest.getByTestId("invite-google").click();
  await expect(guest).toHaveURL((url) => url.pathname === "/", { timeout: 30_000 });
  await admin.goto("/account");
  await expect(await inviteItem(admin, label)).toHaveAttribute("data-status", "joined");
  await guestContext.close();
});

test("canceling a waiting invite removes the created user who never signed in", async ({
  page: admin,
  browser,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "invite flows run once on desktop");
  test.setTimeout(120_000);
  const email = uniqueEmail("canceled");
  const firstLabel = `Cancel ${randomUUID().slice(0, 6)}`;
  const firstLink = await createInvite(admin, firstLabel);

  const firstContext = await newContext(browser);
  const first = await firstContext.newPage();
  let authorizeHit = false;
  await first.route("**/auth/v1/authorize**", async (route) => {
    authorizeHit = true;
    await route.abort();
  });
  await first.goto(firstLink);
  await first.getByTestId("invite-email").fill(email);
  await first.getByTestId("invite-google").click();
  await expect.poll(() => authorizeHit, { timeout: 30_000 }).toBe(true);

  await expect(admin.getByTestId("invite-created")).toBeVisible();
  const firstItem = await inviteItem(admin, firstLabel);
  await expect(firstItem).toHaveAttribute("data-status", "waiting");
  await firstItem.getByTestId("invite-cancel").click();
  await expect(firstItem).toHaveAttribute("data-status", "canceled");
  await expect(firstItem).toContainText("Canceled");
  await expect(firstItem.getByTestId("invite-cancel")).toHaveCount(0);
  await expect(admin.getByTestId("invite-created")).toHaveCount(0);
  await firstContext.close();

  const canceledContext = await newContext(browser);
  const canceledPage = await canceledContext.newPage();
  await canceledPage.goto(firstLink);
  await expect(canceledPage).toHaveURL(new URL("/login", baseUrl()).toString());
  await canceledContext.close();

  // The same email can be invited again: the never-entered user was deleted on cancel.
  const secondLabel = `After cancel ${randomUUID().slice(0, 6)}`;
  const secondLink = await createInvite(admin, secondLabel);
  const secondContext = await newContext(browser);
  const second = await secondContext.newPage();
  await second.goto(secondLink);
  await second.getByTestId("invite-email").fill(email);
  await second.getByTestId("invite-google").click();
  await expect(second).toHaveURL((url) => url.pathname === "/", { timeout: 30_000 });
  await admin.goto("/account");
  await expect(await inviteItem(admin, secondLabel)).toHaveAttribute("data-status", "joined");
  await secondContext.close();
});

test("submitting an invite that was canceled while the page was open redirects to /login", async ({
  page: admin,
  browser,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "invite flows run once on desktop");
  const label = `Canceled open ${randomUUID().slice(0, 6)}`;
  const link = await createInvite(admin, label);
  const context = await newContext(browser);
  const guest = await context.newPage();
  await guest.goto(link);
  await expect(guest.getByTestId("invite-screen")).toBeVisible();

  await admin.goto("/account");
  const item = await inviteItem(admin, label);
  await item.getByTestId("invite-cancel").click();
  await expect(item).toHaveAttribute("data-status", "canceled");

  await guest.getByTestId("invite-email").fill(uniqueEmail("late"));
  await guest.getByTestId("invite-google").click();
  await expect(guest).toHaveURL(new URL("/login", baseUrl()).toString());
  await expect(guest.getByTestId("login-screen")).toBeVisible();
  await context.close();
});

test("invalid, expired, used and canceled links share the same redirect to /login", async ({
  browser,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "invite flows run once on desktop");
  const now = Date.now();
  const cases = [
    { name: "invalid", token: randomInviteToken() },
    { name: "expired", token: randomInviteToken(), seed: "expired" as const },
    { name: "canceled", token: randomInviteToken(), seed: "canceled" as const },
    { name: "used", token: randomInviteToken(), seed: "used" as const },
  ];
  for (const item of cases) {
    if (item.seed === "expired") {
      await seedInvite(item.token, {
        label: "Expired",
        createdAt: new Date(now - 8 * DAY_MS),
        expiresAt: new Date(now - DAY_MS),
      });
    } else if (item.seed === "canceled") {
      await seedInvite(item.token, {
        label: "Canceled",
        createdAt: new Date(now - DAY_MS),
        expiresAt: new Date(now + 6 * DAY_MS),
        canceledAt: new Date(now - 1000),
      });
    } else if (item.seed === "used") {
      await seedInvite(item.token, {
        label: "Used",
        createdAt: new Date(now - DAY_MS),
        expiresAt: new Date(now + 6 * DAY_MS),
        joinedAt: new Date(now - 1000),
      });
    }
  }

  const results: { status: number; location: string; body: string }[] = [];
  const context = await newContext(browser);
  for (const item of cases) {
    const url = new URL(`/invite/${item.token}`, baseUrl()).toString();
    const response = await context.request.get(url, { maxRedirects: 0 });
    expect(response.status(), item.name).toBe(307);
    const location = response.headers()["location"] ?? "";
    expect(new URL(location, baseUrl()).toString(), item.name).toBe(
      new URL("/login", baseUrl()).toString(),
    );
    expect(response.headers()["cache-control"], item.name).toContain("no-store");
    expect(response.headers()["referrer-policy"], item.name).toBe("no-referrer");
    expect(response.headers()["x-robots-tag"], item.name).toContain("noindex");
    results.push({ status: response.status(), location, body: await response.text() });

    const page = await context.newPage();
    await page.goto(url);
    await expect(page, item.name).toHaveURL(new URL("/login", baseUrl()).toString());
    await expect(page.getByTestId("login-screen"), item.name).toBeVisible();
    await expect(page.getByTestId("invite-screen"), item.name).toHaveCount(0);
    await page.close();
  }
  expect(new Set(results.map((r) => `${r.status} ${r.location} ${r.body}`)).size).toBe(1);
  await context.close();

  // `/invite` itself and subpaths are not public: same guest redirect with next.
  const guestContext = await newContext(browser);
  for (const pathname of ["/invite", `/invite/${cases[0]!.token}/extra`]) {
    const response = await guestContext.request.get(`${baseUrl()}${pathname}`, {
      maxRedirects: 0,
    });
    expect(response.status(), pathname).toBe(307);
    expect(response.headers()["location"], pathname).toContain("/login?next=");
  }
  await guestContext.close();
});

test("the mock GoTrue admin API rejects a missing or wrong secret key", async () => {
  const badHeaders: Record<string, string>[] = [{}, { Authorization: "Bearer wrong-secret-key" }];
  for (const headers of badHeaders) {
    const response = await fetch(`${MOCK_SUPABASE_URL}/auth/v1/admin/users`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify({ email: "nope@example.com", email_confirm: true }),
    });
    expect(response.status).toBe(401);
  }
});

test("non-admin accounts do not see Invite a friend and receive 403 from the API", async ({
  browser,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "invite flows run once on desktop");
  const context = await browser.newContext({
    baseURL: baseUrl(),
    storageState: AUTH_STATE_PATHS[1]!,
  });
  const page = await context.newPage();
  await page.goto("/account");
  await expect(page.getByTestId("account-screen")).toBeVisible();
  await expect(page.getByTestId("invite-section")).toHaveCount(0);
  await expect(page.getByText("Invite a friend")).toHaveCount(0);

  expect((await context.request.get("/api/invites")).status()).toBe(403);
  expect(
    (
      await context.request.post("/api/invites", {
        data: { label: "Nope" },
      })
    ).status(),
  ).toBe(403);
  expect(
    (await context.request.delete("/api/invites/11111111-1111-4111-8111-111111111111")).status(),
  ).toBe(403);
  await context.close();
});

test("Google with signup disabled still sends non-invited users back with invite_only", async ({
  browser,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "invite flows run once on desktop");
  const context = await newContext(browser);
  await context.addCookies([
    { name: "mock_google_mode", value: "signup_disabled", url: MOCK_SUPABASE_URL },
  ]);
  const page = await context.newPage();
  await page.goto("/login");
  await page.getByTestId("login-google").click();
  await expect(page).toHaveURL(new URL("/login?authError=invite_only", baseUrl()).toString());
  await expect(page.getByTestId("login-auth-error")).toHaveText(INVITE_ONLY_MESSAGE);
  await context.close();
});

const SCREENSHOT_DIR = path.join(process.cwd(), "test-results", "screenshots", "1320");
const SCREENSHOT_VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
] as const;
const THEMES = ["dark", "light"] as const;

async function auditScreen(page: Page) {
  return page.evaluate(() => {
    const doc = document.scrollingElement as HTMLElement;
    const visible = (el: Element) => {
      const box = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return (
        box.width > 0 &&
        box.height > 0 &&
        style.display !== "none" &&
        style.visibility !== "hidden" &&
        style.opacity !== "0"
      );
    };
    const probe = document.createElement("div");
    probe.style.backgroundColor = "var(--color-primary)";
    probe.style.display = "none";
    document.body.append(probe);
    const primary = getComputedStyle(probe).backgroundColor;
    probe.remove();
    const goldButtons = [...document.querySelectorAll<HTMLElement>("button")].filter((el) => {
      if (!visible(el)) return false;
      const style = getComputedStyle(el);
      return style.backgroundColor === primary && style.borderColor === primary;
    }).length;
    const smallTargets = [
      ...document.querySelectorAll<HTMLElement>("button, input:not([type=checkbox]), a[href]"),
    ]
      .filter(visible)
      .map((el) => {
        const box = el.getBoundingClientRect();
        return {
          label: (
            el.getAttribute("data-testid") ??
            el.getAttribute("aria-label") ??
            el.textContent ??
            el.id
          )
            .trim()
            .slice(0, 40),
          width: Math.round(box.width),
          height: Math.round(box.height),
        };
      })
      .filter((target) => target.width < 44 || target.height < 44);
    const clipped = [...document.querySelectorAll<HTMLElement>("h1, h2, p, button, label, li")]
      .filter((el) => {
        if (!visible(el)) return false;
        const style = getComputedStyle(el);
        return (
          el.scrollWidth > el.clientWidth + 1 &&
          style.overflow !== "auto" &&
          style.textOverflow !== "ellipsis"
        );
      })
      .map((el) => el.textContent?.trim().slice(0, 50));
    return {
      overflowX: doc.scrollWidth - doc.clientWidth,
      goldButtons,
      smallTargets,
      clipped,
    };
  });
}

async function capture(
  page: Page,
  name: string,
  viewport: { width: number; height: number },
  theme: "dark" | "light",
  testInfo: import("@playwright/test").TestInfo,
) {
  await setTheme(page, theme);
  await expect(
    page.getByTestId("invite-section").or(page.getByTestId("invite-screen")),
  ).toBeVisible();
  if (page.url().includes("/account")) {
    await page.getByTestId("invite-section").scrollIntoViewIfNeeded();
    await page.waitForTimeout(80);
  }
  const audit = await auditScreen(page);
  const where = `${name} ${viewport.width}x${viewport.height} ${theme}`;
  expect(audit.overflowX, `${where} overflow`).toBeLessThanOrEqual(0);
  expect(audit.goldButtons, `${where} gold buttons`).toBeLessThanOrEqual(1);
  expect(audit.smallTargets, `${where} touch targets`).toEqual([]);
  expect(audit.clipped, `${where} clipped text`).toEqual([]);
  mkdirSync(SCREENSHOT_DIR, { recursive: true });
  const file = path.join(
    SCREENSHOT_DIR,
    `${name}-${viewport.width}x${viewport.height}-${theme}.png`,
  );
  await page.screenshot({ path: file });
  await testInfo.attach(`${name}-${viewport.width}x${viewport.height}-${theme}.png`, {
    path: file,
    contentType: "image/png",
  });
}

test("/account screenshots: empty, link ready, four statuses (dark/light, 1440x900 and 390x844)", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "screenshots define their own viewports");
  test.setTimeout(180_000);
  await clearInvites();
  let baselineCardTop: number | null = null;

  for (const viewport of SCREENSHOT_VIEWPORTS) {
    await page.setViewportSize(viewport);
    for (const theme of THEMES) {
      await page.goto("/account");
      await expect(page.getByTestId("invite-empty")).toBeVisible();
      await expect(page.getByTestId("invite-create")).toBeVisible();
      if (viewport.width === 1440 && theme === "dark") {
        const cardBox = await page.getByTestId("account-card").boundingBox();
        baselineCardTop = cardBox?.y ?? null;
      }
      await capture(page, "account-empty", viewport, theme, testInfo);
    }
  }

  const readyLabel = "Ana";
  for (const viewport of SCREENSHOT_VIEWPORTS) {
    await page.setViewportSize(viewport);
    for (const theme of THEMES) {
      await clearInvites();
      await page.goto("/account");
      await page.getByTestId("invite-label").fill(readyLabel);
      await page.getByTestId("invite-create").click();
      await expect(page.getByTestId("invite-created")).toBeVisible();
      await capture(page, "account-link-ready", viewport, theme, testInfo);
    }
  }

  await clearInvites();
  const now = Date.now();
  await seedInvite(randomInviteToken(), {
    label: "Waiting Friend",
    createdAt: new Date(now - DAY_MS),
    expiresAt: new Date(now + 6 * DAY_MS),
  });
  await seedInvite(randomInviteToken(), {
    label: "Joined Friend",
    createdAt: new Date(now - 2 * DAY_MS),
    expiresAt: new Date(now + 5 * DAY_MS),
    joinedAt: new Date(now - DAY_MS),
  });
  await seedInvite(randomInviteToken(), {
    label: "Expired Friend",
    createdAt: new Date(now - 9 * DAY_MS),
    expiresAt: new Date(now - 2 * DAY_MS),
  });
  await seedInvite(randomInviteToken(), {
    label: "Canceled Friend",
    createdAt: new Date(now - DAY_MS),
    expiresAt: new Date(now + 6 * DAY_MS),
    canceledAt: new Date(now - 1000),
  });
  for (const viewport of SCREENSHOT_VIEWPORTS) {
    await page.setViewportSize(viewport);
    for (const theme of THEMES) {
      await page.goto("/account");
      await expect(page.getByTestId("invite-list")).toBeVisible();
      await expect(page.getByTestId("invite-item")).toHaveCount(4);
      for (const status of ["Waiting", "Joined", "Expired", "Canceled"]) {
        await expect(page.getByTestId("invite-list")).toContainText(status);
      }
      const waitingItem = page.getByTestId("invite-item").filter({ hasText: "Waiting Friend" });
      const expiredItem = page.getByTestId("invite-item").filter({ hasText: "Expired Friend" });
      const joinedItem = page.getByTestId("invite-item").filter({ hasText: "Joined Friend" });
      const canceledItem = page.getByTestId("invite-item").filter({ hasText: "Canceled Friend" });
      await expect(waitingItem.getByTestId("invite-expiry")).toHaveText(
        /^Expires [A-Z][a-z]{2} \d{1,2}, \d{4}$/,
      );
      await expect(expiredItem.getByTestId("invite-expiry")).toHaveText(
        /^Expired [A-Z][a-z]{2} \d{1,2}, \d{4}$/,
      );
      await expect(joinedItem.getByTestId("invite-expiry")).toHaveCount(0);
      await expect(canceledItem.getByTestId("invite-expiry")).toHaveCount(0);
      await expect(joinedItem).not.toContainText(/Expir/);
      await expect(canceledItem).not.toContainText(/Expir/);
      if (viewport.width === 1440) {
        const cardBox = await page.getByTestId("account-card").boundingBox();
        expect(baselineCardTop, "baseline account card top").not.toBeNull();
        expect(
          Math.round(cardBox!.y),
          "account card stays at the top as the invite list grows",
        ).toBe(Math.round(baselineCardTop!));
      }
      await capture(page, "account-list", viewport, theme, testInfo);
    }
  }
});

test("/invite screenshots: normal, email error and sending states for a valid link", async ({
  page: admin,
  browser,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "screenshots define their own viewports");
  test.setTimeout(180_000);
  await clearInvites();
  const link = await createInvite(admin, "Screenshot Friend");

  for (const viewport of SCREENSHOT_VIEWPORTS) {
    for (const theme of THEMES) {
      // Normal
      let context = await newContext(browser);
      let guest = await context.newPage();
      await guest.setViewportSize(viewport);
      await guest.goto(link);
      await expect(guest.getByTestId("invite-screen")).toBeVisible();
      await expect(guest.getByTestId("invite-google")).toContainText("Continue with Google");
      await capture(guest, "invite-normal", viewport, theme, testInfo);
      await context.close();

      // Email error
      context = await newContext(browser);
      guest = await context.newPage();
      await guest.setViewportSize(viewport);
      await guest.goto(link);
      await guest.getByTestId("invite-email").fill("not-an-email");
      await guest.getByTestId("invite-google").click();
      await expect(guest.getByTestId("invite-email-error")).toContainText(
        "Enter a valid email address.",
      );
      await capture(guest, "invite-email-error", viewport, theme, testInfo);
      await context.close();

      // Sending (pending button): hold the Next server action request.
      context = await newContext(browser);
      guest = await context.newPage();
      await guest.setViewportSize(viewport);
      await guest.goto(link);
      let release: () => void = () => {};
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      await guest.route("**/invite/**", async (route) => {
        if (route.request().method() === "POST") {
          await gate;
          await route.abort();
          return;
        }
        await route.continue();
      });
      await guest.getByTestId("invite-email").fill(uniqueEmail("sending"));
      const click = guest.getByTestId("invite-google").click();
      await expect(guest.getByTestId("invite-google")).toContainText("Redirecting to Google…");
      await expect(guest.getByTestId("invite-google")).toHaveAttribute("aria-busy", "true");
      await capture(guest, "invite-sending", viewport, theme, testInfo);
      release();
      await click.catch(() => undefined);
      await context.close();
    }
  }
});
