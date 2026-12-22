import http from "node:http";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";

const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwcEj4DwADRAHQPOLpDgAAAABJRU5ErkJggg==",
  "base64",
);

async function mockArtOrigin(context: BrowserContext) {
  await context.route("**/_next/image*", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PIXEL }),
  );
}

interface SwProxy {
  readonly origin: string;
  setVersion(version: string): void;
  close(): Promise<void>;
}

/**
 * Proxy que simula um deploy trocando o `VERSION` de `/sw.js` para a versão
 * pedida, mantendo o resto do app igual ao servidor de produção de E2E.
 */
async function startSwProxy(target: string): Promise<SwProxy> {
  const targetUrl = new URL(target);
  let version = "v3";
  const server = http.createServer((req, res) => {
    const pathname = new URL(req.url ?? "/", "http://proxy.invalid").pathname;
    if (pathname === "/sw.js") {
      void (async () => {
        try {
          const upstream = await fetch(`${targetUrl.origin}/sw.js`, { cache: "no-store" });
          if (!upstream.ok) {
            res.writeHead(upstream.status);
            res.end();
            return;
          }
          const source = await upstream.text();
          const pattern = /const VERSION = "[^"]+";/;
          if (!pattern.test(source)) {
            res.writeHead(502);
            res.end("could not find VERSION in sw.js");
            return;
          }
          const deployed = source.replace(pattern, `const VERSION = "${version}";`);
          res.writeHead(200, {
            "content-type": "application/javascript; charset=utf-8",
            "cache-control": "no-store",
            "service-worker-allowed": "/",
          });
          res.end(deployed);
        } catch {
          if (!res.headersSent) res.writeHead(502);
          res.end();
        }
      })();
      return;
    }
    const headers = { ...req.headers, host: targetUrl.host };
    const upstream = http.request(
      {
        hostname: targetUrl.hostname,
        port: targetUrl.port || 80,
        path: req.url,
        method: req.method,
        headers,
      },
      (upstreamRes) => {
        res.writeHead(upstreamRes.statusCode ?? 502, upstreamRes.headers);
        upstreamRes.pipe(res);
      },
    );
    upstream.on("error", () => {
      if (!res.headersSent) res.writeHead(502);
      res.end();
    });
    req.pipe(upstream);
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, () => resolve());
  });
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  return {
    origin: `http://localhost:${port}`,
    setVersion(next) {
      version = next;
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

async function waitForServiceWorker(page: Page): Promise<void> {
  await page.waitForFunction(
    async () => {
      if (!("serviceWorker" in navigator)) return false;
      const registration = await navigator.serviceWorker.ready;
      return (
        registration.active?.state === "activated" && navigator.serviceWorker.controller !== null
      );
    },
    undefined,
    { timeout: 20_000 },
  );
}

test("a secondary tab clears the update banner and reloads when another tab activates the new worker (#1181)", async ({
  page,
  context,
}, testInfo) => {
  test.setTimeout(120_000);
  const baseURL = testInfo.project.use.baseURL;
  expect(typeof baseURL).toBe("string");
  await context.addInitScript(() => {
    (window as Window & { __RIFTBOUND_E2E_SW__?: boolean }).__RIFTBOUND_E2E_SW__ = true;
  });
  await mockArtOrigin(context);

  const proxy = await startSwProxy(baseURL as string);
  const pageB = await context.newPage();
  const errors: string[] = [];
  for (const current of [page, pageB]) {
    current.on("pageerror", (error) => errors.push(error.message));
  }
  try {
    const url = `${proxy.origin}/play`;
    await page.goto(url, { waitUntil: "networkidle" });
    await waitForServiceWorker(page);
    await pageB.goto(url, { waitUntil: "networkidle" });
    await waitForServiceWorker(pageB);
    await expect(page.getByTestId("play-hub")).toBeVisible();
    await expect(pageB.getByTestId("play-hub")).toBeVisible();

    await page.evaluate(() => {
      (window as Window & { __i1181Marker?: string }).__i1181Marker = "A-old";
    });
    await pageB.evaluate(() => {
      (window as Window & { __i1181Marker?: string }).__i1181Marker = "B-old";
    });

    proxy.setVersion("v4");
    const triggerUpdate = (target: Page) =>
      target.evaluate(async () => {
        const registration = await navigator.serviceWorker.getRegistration();
        await registration?.update();
      });
    await triggerUpdate(page);
    await triggerUpdate(pageB);

    const bannerA = page.getByTestId("offline-update-banner");
    const bannerB = pageB.getByTestId("offline-update-banner");
    await expect(bannerA).toBeVisible({ timeout: 30_000 });
    await expect(bannerB).toBeVisible({ timeout: 30_000 });
    await expect(bannerA).toContainText("A new version is ready.");
    await expect(bannerB).toContainText("A new version is ready.");
    await testInfo.attach("multitab-both-banners.png", {
      body: await pageB.screenshot(),
      contentType: "image/png",
    });

    // Tab A reloads itself after SKIP_WAITING activates the new worker.
    const aReloaded = page.waitForEvent("load", { timeout: 30_000 });
    const bReloaded = pageB.waitForEvent("load", { timeout: 30_000 });
    await bannerA.getByRole("button", { name: "Reload" }).click();
    await Promise.all([aReloaded, bReloaded]);

    expect(
      await page.evaluate(
        () => (window as Window & { __i1181Marker?: string }).__i1181Marker ?? null,
      ),
    ).toBeNull();
    await expect(bannerA).toHaveCount(0);

    // Tab B did not click anything, yet it must not keep the dead banner: it reloads too.
    expect(
      await pageB.evaluate(
        () => (window as Window & { __i1181Marker?: string }).__i1181Marker ?? null,
      ),
    ).toBeNull();
    await expect(bannerB).toHaveCount(0);

    for (const current of [page, pageB]) {
      await expect
        .poll(
          () =>
            current.evaluate(async () => {
              const keys = await caches.keys();
              return {
                hasV4: keys.includes("riftbound-shell-v4"),
                hasV3: keys.includes("riftbound-shell-v3"),
              };
            }),
          { timeout: 20_000 },
        )
        .toEqual({ hasV4: true, hasV3: false });
    }

    await testInfo.attach("multitab-after-reload.png", {
      body: await pageB.screenshot(),
      contentType: "image/png",
    });
    expect(errors).toEqual([]);
  } finally {
    await pageB.close();
    await proxy.close();
  }
});
