import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { dynamic, GET } from "@/app/api/offline/assets/route";
import { listStaticAssets, offlineAssetsResponse } from "@/lib/offline/assets";

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), "rb-offline-assets-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("#1170 /api/offline/assets", () => {
  it("is prerendered at build time so production does not depend on .next/static at runtime", () => {
    expect(dynamic).toBe("force-static");
  });

  it("lists only static asset extensions under /_next/static, sorted", async () => {
    const root = await makeTempDir();
    await mkdir(path.join(root, "chunks"), { recursive: true });
    await mkdir(path.join(root, "build-id"), { recursive: true });
    await writeFile(path.join(root, "chunks", "b.css"), "");
    await writeFile(path.join(root, "chunks", "a.js"), "");
    await writeFile(path.join(root, "chunks", "ignore.txt"), "");
    await writeFile(path.join(root, "build-id", "font.woff2"), "");

    expect(await listStaticAssets(root)).toEqual([
      "/_next/static/build-id/font.woff2",
      "/_next/static/chunks/a.js",
      "/_next/static/chunks/b.css",
    ]);
  });

  it("still sends Cache-Control: no-store on the error fallback when the build dir is missing", async () => {
    const root = await makeTempDir();
    const previous = process.cwd();
    process.chdir(root);
    try {
      const response = await GET();
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.json()).toEqual([]);
    } finally {
      process.chdir(previous);
    }
  });

  it("serves the built static list with no-store", async () => {
    const root = await makeTempDir();
    await mkdir(path.join(root, ".next", "static", "chunks"), { recursive: true });
    await writeFile(path.join(root, ".next", "static", "chunks", "worker.js"), "");
    const previous = process.cwd();
    process.chdir(root);
    try {
      const response = await GET();
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.json()).toEqual(["/_next/static/chunks/worker.js"]);
    } finally {
      process.chdir(previous);
    }
  });

  it("wraps the asset list with no-store", async () => {
    const response = offlineAssetsResponse(["/_next/static/chunks/a.js"]);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual(["/_next/static/chunks/a.js"]);
  });
});
