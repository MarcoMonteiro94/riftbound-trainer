import { expect, test, type APIRequestContext, type TestInfo } from "@playwright/test";

/** Short regression guard for issue #1062: dynamic pages must finish streaming. */
const REQUEST_TIMEOUT_MS = 5000;
const COMPLETE_PAGES = ["/", "/login", "/play", "/online", "/decks", "/cards"] as const;

function baseUrl(testInfo: TestInfo): string {
  const configured = testInfo.project.use.baseURL;
  return typeof configured === "string" ? configured : "http://localhost:3100";
}

async function fetchComplete(
  request: APIRequestContext,
  path: string,
  testInfo: TestInfo,
): Promise<{ status: number; body: string }> {
  const response = await request.get(`${baseUrl(testInfo)}${path}`, {
    timeout: REQUEST_TIMEOUT_MS,
    maxRedirects: 0,
  });
  const body = await response.text();
  expect(body.length).toBeGreaterThan(0);
  return { status: response.status(), body };
}

for (const path of COMPLETE_PAGES) {
  test(`${path} completes its full response within ${REQUEST_TIMEOUT_MS}ms`, async ({
    page,
    playwright,
  }) => {
    // The suite is signed in by default; /login is the public entry, so a
    // signed-in request would be redirected to / instead of rendering the page.
    const guest =
      path === "/login"
        ? await playwright.request.newContext({ storageState: { cookies: [], origins: [] } })
        : null;
    try {
      const { status, body } = await fetchComplete(guest ?? page.request, path, test.info());
      expect(status).toBe(200);
      expect(body.length).toBeGreaterThan(1000);
      expect(body.trimEnd().endsWith("</html>")).toBe(true);
      expect(body).not.toContain("Application error");
    } finally {
      await guest?.dispose();
    }
  });
}

test(`/readyz completes with short JSON readiness within ${REQUEST_TIMEOUT_MS}ms`, async ({
  page,
}) => {
  const { status, body } = await fetchComplete(page.request, "/readyz", test.info());
  expect([200, 503]).toContain(status);
  const json = JSON.parse(body) as { ok?: unknown; ready?: unknown };
  expect(typeof json.ok).toBe("boolean");
  expect(json.ready).toBe(status === 200);
});
