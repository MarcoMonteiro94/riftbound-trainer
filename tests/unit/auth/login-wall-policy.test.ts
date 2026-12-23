import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  isFileLikePath,
  isProtectedApiPath,
  isProtectedPagePath,
  isPublicApiPath,
  isPublicPath,
} from "@/lib/auth/routes";

const VALID_INVITE_TOKEN = "A".repeat(43);

const ROOT = process.cwd();
const APP_DIR = path.join(ROOT, "src", "app");
const PUBLIC_DIR = path.join(ROOT, "public");

const PUBLIC_APP_PATHS = new Set(["/login", "/auth/callback", "/readyz", "/version"]);
const PUBLIC_METADATA_PATHS = new Set([
  "/manifest.webmanifest",
  "/robots.txt",
  "/favicon.ico",
  "/icon.svg",
  "/apple-icon",
]);

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

function routePathFor(file: string): string {
  const dir = path.relative(APP_DIR, path.dirname(file));
  if (dir === "") return "/";
  const segments = dir
    .split(path.sep)
    .filter((segment) => !(segment.startsWith("(") && segment.endsWith(")")));
  return `/${segments.join("/")}`;
}

function metadataPathFor(relative: string): string {
  const base = path.basename(relative);
  if (base === "robots.ts" || base === "robots.js") return "/robots.txt";
  if (base === "manifest.ts" || base === "manifest.js") return "/manifest.webmanifest";
  if (base === "sitemap.ts" || base === "sitemap.js") return "/sitemap.xml";
  if (base.startsWith("opengraph-image")) return "/opengraph-image";
  if (base.startsWith("twitter-image")) return "/twitter-image";
  if (base === "icon.svg" || base === "icon.tsx" || base === "icon.png") return "/icon.svg";
  if (base.startsWith("apple-icon")) return "/apple-icon";
  return "";
}

const appFiles = walk(APP_DIR);
const pageFiles = appFiles.filter((file) => path.basename(file) === "page.tsx");
const routeFiles = appFiles.filter((file) => path.basename(file) === "route.ts");
const metadataFiles = appFiles.filter((file) => {
  if (path.basename(file) === "page.tsx" || path.basename(file) === "route.ts") return false;
  const base = path.basename(file);
  return (
    base === "robots.ts" ||
    base === "manifest.ts" ||
    base === "sitemap.ts" ||
    base === "icon.svg" ||
    base.startsWith("opengraph-image") ||
    base.startsWith("twitter-image") ||
    base.startsWith("apple-icon")
  );
});

describe("login wall regression guard (#1307)", () => {
  it("every page on disk is closed unless it is in the explicit public list, with a server guard", () => {
    expect(pageFiles.length).toBeGreaterThan(10);
    for (const file of pageFiles) {
      const route = routePathFor(file);
      const source = readFileSync(file, "utf8");
      const relative = path.relative(ROOT, file);
      if (PUBLIC_APP_PATHS.has(route)) {
        expect(isPublicPath(route), relative).toBe(true);
        continue;
      }
      // #1320: only the exact `/invite/<token>` format is public (never `/invite` or a subpath).
      if (route === "/invite/[token]") {
        expect(isPublicPath(`/invite/${VALID_INVITE_TOKEN}`), relative).toBe(true);
        expect(isPublicPath("/invite"), relative).toBe(false);
        expect(isPublicPath("/invite/abc"), relative).toBe(false);
        expect(isPublicPath(`/invite/${VALID_INVITE_TOKEN}/extra`), relative).toBe(false);
        expect(isPublicPath(`/invite/${VALID_INVITE_TOKEN}x`), relative).toBe(false);
        expect(source, relative).toMatch(/isInviteToken\s*\(/);
        expect(source, relative).toMatch(/redirect\s*\(\s*"\/login"\s*\)/);
        continue;
      }
      // `/login` style public check above; dynamic/public metadata pages are closed too.
      expect(isPublicPath(route), relative).toBe(false);
      expect(isProtectedPagePath(route), relative).toBe(true);
      expect(source, `${relative} must call requirePageUser`).toMatch(/requirePageUser\s*\(/);
    }
  });

  it("every route handler on disk is closed unless in the explicit public list, with an API guard", () => {
    expect(routeFiles.length).toBeGreaterThan(10);
    for (const file of routeFiles) {
      const route = routePathFor(file);
      const source = readFileSync(file, "utf8");
      const relative = path.relative(ROOT, file);
      if (PUBLIC_APP_PATHS.has(route)) {
        expect(isPublicPath(route), relative).toBe(true);
        continue;
      }
      expect(isPublicPath(route), relative).toBe(false);
      if (route.startsWith("/api")) {
        expect(isProtectedApiPath(route), relative).toBe(true);
        expect(isPublicApiPath(route), relative).toBe(false);
        // `/api/offline/assets` is prerendered at build for #1170 (Vercel has no
        // `.next/static` at runtime); the proxy is the deny-by-default gate.
        if (route !== "/api/offline/assets") {
          expect(source, `${relative} must call requireApiUser/requireApiBetaUser`).toMatch(
            /requireApi(?:Beta)?User\s*\(/,
          );
        }
      } else {
        expect(isProtectedPagePath(route), relative).toBe(true);
      }
    }
  });

  it("only exposes the allowed metadata routes and has no Open Graph image", () => {
    for (const file of metadataFiles) {
      const relative = path.relative(APP_DIR, file);
      const metadataPath = metadataPathFor(relative);
      expect(metadataPath, relative).not.toBe("");
      expect(isPublicPath(metadataPath), relative).toBe(PUBLIC_METADATA_PATHS.has(metadataPath));
    }
    expect(existsSync(path.join(APP_DIR, "opengraph-image.tsx"))).toBe(false);
    expect(existsSync(path.join(APP_DIR, "twitter-image.tsx"))).toBe(false);
    expect(existsSync(path.join(APP_DIR, "sitemap.ts"))).toBe(false);

    const layout = readFileSync(path.join(APP_DIR, "layout.tsx"), "utf8");
    expect(layout).toMatch(/robots:\s*\{[\s\S]*index:\s*false[\s\S]*follow:\s*false/);
    expect(layout).not.toMatch(/openGraph\s*:|twitter\s*:/);
  });

  it("public files are only sw.js and /icons/*; audio and cosmetics are gated", () => {
    const files = walk(PUBLIC_DIR);
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const relative = path.relative(PUBLIC_DIR, file).split(path.sep).join("/");
      const urlPath = `/${relative}`;
      const allowed = relative === "sw.js" || relative.startsWith("icons/");
      if (allowed) {
        expect(isPublicPath(urlPath), urlPath).toBe(true);
        continue;
      }
      expect(isPublicPath(urlPath), urlPath).toBe(false);
      expect(isProtectedPagePath(urlPath), urlPath).toBe(true);
      expect(isFileLikePath(urlPath), urlPath).toBe(true);
    }
    const relativeFiles = files.map((file) =>
      path.relative(PUBLIC_DIR, file).split(path.sep).join("/"),
    );
    expect(relativeFiles).toContain("sw.js");
    expect(relativeFiles.some((file) => file.startsWith("audio/"))).toBe(true);
    expect(relativeFiles.some((file) => file.startsWith("cosmetics/"))).toBe(true);
  });

  it("new routes are closed by default", () => {
    for (const path of [
      "/brand-new-page",
      "/api/brand-new-endpoint",
      "/new/asset.png",
      "/new/audio.mp3",
      "/new/feature",
      "/invite",
      "/invite/",
      "/invite/short",
      `/invite/${VALID_INVITE_TOKEN}/`,
      `/invite/${VALID_INVITE_TOKEN}/nested`,
      `/invite/${VALID_INVITE_TOKEN}.png`,
      "/INVITE/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
    ]) {
      expect(isPublicPath(path), path).toBe(false);
      expect(isProtectedPagePath(path), path).toBe(true);
    }
  });
});
