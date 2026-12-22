import { spawn, spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readdir, rm, symlink } from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { expect, request, test } from "@playwright/test";
import { AUTH_STATE_PATH, MOCK_SUPABASE_ANON_KEY, MOCK_SUPABASE_URL } from "./support/auth-state";

const REPO_ROOT = process.cwd();
const ASSET_EXT = /\.(?:js|css|woff2?|png|webp|svg|json|wasm)$/;

async function diskStaticAssets(): Promise<string[]> {
  const out: string[] = [];
  const walk = async (dir: string, prefix: string) => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const relative = `${prefix}/${entry.name}`;
      if (entry.isDirectory()) await walk(path.join(dir, entry.name), relative);
      else if (ASSET_EXT.test(entry.name)) out.push(relative);
    }
  };
  await walk(path.join(REPO_ROOT, ".next", "static"), "/_next/static");
  return out.sort();
}

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

/**
 * So sobe servidor quando o projeto `desktop` roda o spec: o teste é de uma rota de API e
 * o servidor extra (Vercel-like) não precisa repetir no mobile.
 */
async function startVercelLikeServer(): Promise<{ url: string; stop: () => Promise<void> }> {
  const tmp = await mkdtemp(path.join(REPO_ROOT, ".next-vercel-like-"));
  const stop = async () => {
    await rm(tmp, { recursive: true, force: true });
  };
  // Hardlinks deixam a cópia instantânea e não alteram o build real. O `.next/static` da cópia
  // fica vazio, como no filesystem da função na Vercel (os chunks estáticos ficam no CDN).
  const copied = spawnSync("cp", ["-al", path.join(REPO_ROOT, ".next"), path.join(tmp, ".next")]);
  if (copied.status !== 0) {
    await stop();
    throw new Error(`cp -al failed: ${copied.stderr.toString()}`);
  }
  await rm(path.join(tmp, ".next", "static"), { recursive: true, force: true });
  await mkdir(path.join(tmp, ".next", "static"), { recursive: true });
  await symlink(path.join(REPO_ROOT, "node_modules"), path.join(tmp, "node_modules"));
  await symlink(path.join(REPO_ROOT, "package.json"), path.join(tmp, "package.json"));

  const port = await freePort();
  const child = spawn(
    process.execPath,
    [
      path.join(REPO_ROOT, "node_modules", "next", "dist", "bin", "next"),
      "start",
      "-p",
      String(port),
    ],
    {
      cwd: tmp,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        NEXT_PUBLIC_E2E: "1",
        NEXT_PUBLIC_SUPABASE_URL: MOCK_SUPABASE_URL,
        NEXT_PUBLIC_SUPABASE_ANON_KEY: MOCK_SUPABASE_ANON_KEY,
      },
    },
  );
  let output = "";
  child.stdout.on("data", (chunk) => (output += String(chunk)));
  child.stderr.on("data", (chunk) => (output += String(chunk)));

  const url = `http://localhost:${port}`;
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      await stop();
      throw new Error(`next start exited early (${child.exitCode}):\n${output}`);
    }
    try {
      const response = await fetch(`${url}/login`);
      if (response.ok) {
        return {
          url,
          stop: async () => {
            child.kill("SIGTERM");
            await new Promise<void>((resolve) => {
              const timer = setTimeout(() => {
                child.kill("SIGKILL");
                resolve();
              }, 5_000);
              child.once("exit", () => {
                clearTimeout(timer);
                resolve();
              });
            });
            await stop();
          },
        };
      }
    } catch {
      // Server still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  child.kill("SIGKILL");
  await stop();
  throw new Error(`next start did not become ready:\n${output}`);
}

test("#1170 /api/offline/assets returns the build chunks with no-store", async ({ page }) => {
  const response = await page.request.get("/api/offline/assets");
  expect(response.status()).toBe(200);
  expect(response.headers()["cache-control"]).toBe("no-store");
  const files = (await response.json()) as unknown;
  expect(Array.isArray(files)).toBe(true);
  const list = files as string[];
  expect(list.length).toBeGreaterThan(0);
  expect(list).toEqual(await diskStaticAssets());
  for (const file of list) expect(file).toMatch(/^\/_next\/static\/.+/);
});

test("#1170 /api/offline/assets serves the build manifest without .next/static at runtime (Vercel-like)", async ({}, testInfo) => {
  test.skip(
    testInfo.project.name !== "desktop",
    "Route de API coberta uma vez no projeto desktop.",
  );
  const server = await startVercelLikeServer();
  try {
    // #1307: the endpoint is protected by the proxy even though it stays prerendered.
    const guest = await fetch(`${server.url}/api/offline/assets`);
    expect(guest.status).toBe(401);
    expect(await guest.text()).toContain("unauthorized");

    const api = await request.newContext({
      baseURL: server.url,
      storageState: AUTH_STATE_PATH,
    });
    try {
      const response = await api.get("/api/offline/assets");
      expect(response.status()).toBe(200);
      expect(response.headers()["cache-control"]).toBe("no-store");
      const list = (await response.json()) as string[];
      expect(list.length).toBeGreaterThan(0);
      expect(list).toEqual(await diskStaticAssets());
    } finally {
      await api.dispose();
    }
  } finally {
    await server.stop();
  }
});
