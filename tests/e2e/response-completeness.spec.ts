import { expect, test, type TestInfo } from "@playwright/test";

/** Short regression guard for issue #1062: dynamic pages must finish streaming. */
const REQUEST_TIMEOUT_MS = 5000;
const COMPLETE_PAGES = ["/", "/login", "/play", "/online", "/decks", "/cards"] as const;

function baseUrl(testInfo: TestInfo): string {
  const configured = testInfo.project.use.baseURL;
  return typeof configured === "string" ? configured : "http://localhost:3100";
}

async function fetchComplete(
  path: string,
  testInfo: TestInfo,
): Promise<{ status: number; body: string }> {
  const response = await fetch(`${baseUrl(testInfo)}${path}`, {
    redirect: "follow",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const body = await response.text();
  expect(body.length).toBeGreaterThan(0);
  return { status: response.status, body };
}

for (const path of COMPLETE_PAGES) {
  test(`${path} completes its full response within ${REQUEST_TIMEOUT_MS}ms`, async () => {
    const { status, body } = await fetchComplete(path, test.info());
    expect(status).toBe(200);
    expect(body.length).toBeGreaterThan(1000);
    expect(body.trimEnd().endsWith("</html>")).toBe(true);
    expect(body).not.toContain("Application error");
  });
}

test(`/readyz completes with short JSON readiness within ${REQUEST_TIMEOUT_MS}ms`, async () => {
  const { status, body } = await fetchComplete("/readyz", test.info());
  expect([200, 503]).toContain(status);
  const json = JSON.parse(body) as { ok?: unknown; ready?: unknown };
  expect(typeof json.ok).toBe("boolean");
  expect(json.ready).toBe(status === 200);
});
