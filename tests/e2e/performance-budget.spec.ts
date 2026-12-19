import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { gzipSync } from "node:zlib";

const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

const MAX_HTML_BYTES = 250 * 1024;
const MAX_GZIP_BYTES = 80 * 1024;
const MAX_FLIGHT_BYTES = 150 * 1024;

/**
 * Mede no servidor sem banco (3101, subido pelo webServer do Playwright): a lista de decks salvos
 * entra no payload RSC de /cards, e com specs paralelos o banco compartilhado acumula decks de
 * outros testes (#882). Sem banco o payload é o mesmo em qualquer ordem e continua testando a rota real.
 */
const baseUrl = () =>
  process.env.E2E_NO_DB_BASE_URL ?? process.env.E2E_BASE_URL ?? "http://localhost:3101";

async function mockArt(page: Page) {
  await page.route("**/_next/image*", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }),
  );
}

/** Bytes of the serialized React Server Components stream embedded in the HTML. */
function flightBytes(html: string): number {
  return [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)]
    .map((match) => match[1] ?? "")
    .filter((script) => script.includes("self.__next_f.push"))
    .reduce((total, script) => total + Buffer.byteLength(script), 0);
}

interface LcpEntry {
  readonly tag: string | null;
  readonly className: string | null;
  readonly src: string | null;
  readonly text: string;
  readonly size: number;
}

async function measureLcp(page: Page): Promise<LcpEntry | null> {
  return page.evaluate(
    () =>
      new Promise<LcpEntry | null>((resolve) => {
        let latest: LcpEntry | null = null;
        try {
          const observer = new PerformanceObserver((list) => {
            for (const item of list.getEntries()) {
              const entry = item as LargestContentfulPaint;
              const element = entry.element;
              latest = {
                tag: element?.tagName ?? null,
                className: typeof element?.className === "string" ? element.className : null,
                src: element?.getAttribute("src") ?? entry.url ?? null,
                text: (element?.textContent ?? "").trim().slice(0, 80),
                size: Math.round(entry.size),
              };
            }
          });
          observer.observe({ type: "largest-contentful-paint", buffered: true });
          setTimeout(() => {
            observer.disconnect();
            resolve(latest);
          }, 1200);
        } catch {
          resolve(null);
        }
      }),
  );
}

async function checkRoute(page: Page, testInfo: TestInfo, route: string) {
  await mockArt(page);
  const warnings: string[] = [];
  page.on("console", (message) => {
    if (message.text().includes("Largest Contentful Paint")) warnings.push(message.text());
  });

  const url = `${baseUrl()}${route}`;
  const response = await page.request.get(url);
  expect(response.status()).toBe(200);
  const html = (await response.body()).toString("utf8");
  const htmlSize = Buffer.byteLength(html);
  const gzipSize = gzipSync(html).length;
  const flightSize = flightBytes(html);

  await page.goto(url);
  if (route === "/cards") await expect(page.getByTestId("card-tile").first()).toBeVisible();
  else await expect(page.getByRole("heading", { level: 1, name: "New deck" })).toBeVisible();
  const lcp = await measureLcp(page);

  const report = {
    project: testInfo.project.name,
    route,
    htmlBytes: htmlSize,
    gzipBytes: gzipSize,
    flightBytes: flightSize,
    lcp,
  };
  console.log(`[budget] ${JSON.stringify(report)}`);
  await testInfo.attach(`budget-${route.replace(/\W+/g, "-")}-${testInfo.project.name}`, {
    body: JSON.stringify(report, null, 2),
    contentType: "application/json",
  });

  expect(htmlSize < MAX_HTML_BYTES || gzipSize < MAX_GZIP_BYTES).toBe(true);
  expect(flightSize).toBeLessThan(MAX_FLIGHT_BYTES);
  expect(warnings, "Next LCP warning in console").toEqual([]);
}

test("/cards stays within the document and payload budget", async ({ page }, testInfo) => {
  await checkRoute(page, testInfo, "/cards");
});

test("/decks/new stays within the document and payload budget", async ({ page }, testInfo) => {
  await checkRoute(page, testInfo, "/decks/new");
});
