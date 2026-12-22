import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const SRC = path.join(ROOT, "src");

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (/\.(ts|tsx|js|jsx|mjs|cjs)$/.test(entry)) out.push(full);
  }
  return out;
}

const files = walk(SRC);
const byAbsolute = new Set(files);

function resolveImport(fromFile: string, specifier: string): string | null {
  let base: string;
  if (specifier.startsWith("@/")) base = path.join(SRC, specifier.slice(2));
  else if (specifier.startsWith(".")) base = path.resolve(path.dirname(fromFile), specifier);
  else return null;
  for (const candidate of [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}.js`,
    `${base}.jsx`,
    path.join(base, "index.ts"),
    path.join(base, "index.tsx"),
  ]) {
    if (byAbsolute.has(candidate)) return candidate;
  }
  return null;
}

function importsOf(file: string): string[] {
  const source = readFileSync(file, "utf8");
  const out: string[] = [];
  for (const pattern of [
    /(?:import|export)\s+(?:type\s+)?(?:[^'"]*?\s+from\s+)?["']([^"']+)["']/g,
    /import\(\s*["']([^"']+)["']\s*\)/g,
  ]) {
    for (const match of source.matchAll(pattern)) {
      const resolved = resolveImport(file, match[1]!);
      if (resolved !== null) out.push(resolved);
    }
  }
  return out;
}

describe("SUPABASE_SECRET_KEY never reaches the client bundle (#1320)", () => {
  const readsSecret = /["']SUPABASE_SECRET_KEY["']/;
  const secretFiles = files.filter((file) => readsSecret.test(readFileSync(file, "utf8")));

  it("only the server-only invite admin module reads the secret", () => {
    expect(secretFiles.map((file) => path.relative(ROOT, file)).sort()).toEqual([
      "src/lib/auth/invite-admin.ts",
    ]);
    for (const file of secretFiles) {
      const source = readFileSync(file, "utf8");
      expect(source).toMatch(/import\s+["']server-only["']/);
      expect(source).not.toMatch(/^\s*["']use client["']/m);
      expect(source).not.toMatch(/NEXT_PUBLIC_SUPABASE_SECRET/);
    }
  });

  it(
    "no client component transitively imports the secret module or server-only admin",
    { timeout: 30_000 },
    () => {
      const clients = files.filter((file) =>
        /^\s*["']use client["']/.test(readFileSync(file, "utf8")),
      );
      expect(clients.length).toBeGreaterThan(10);
      const admin = path.join(SRC, "lib", "auth", "invite-admin.ts");
      const violations: string[] = [];
      for (const start of clients) {
        const seen = new Set<string>();
        const queue = [start];
        while (queue.length > 0) {
          const current = queue.pop()!;
          if (seen.has(current)) continue;
          seen.add(current);
          if (current === admin) {
            violations.push(`${path.relative(ROOT, start)} -> ${path.relative(ROOT, current)}`);
            continue;
          }
          const source = readFileSync(current, "utf8");
          if (readsSecret.test(source)) {
            violations.push(
              `${path.relative(ROOT, start)} -> ${path.relative(ROOT, current)} (secret)`,
            );
          }
          queue.push(...importsOf(current));
        }
      }
      expect(violations).toEqual([]);
    },
  );

  it(
    "the built client chunks do not contain the secret variable name when a build exists",
    { timeout: 30_000 },
    () => {
      const staticDir = path.join(ROOT, ".next", "static");
      if (!existsSync(staticDir)) return;
      const chunks = walk(staticDir).filter((file) => file.endsWith(".js"));
      const hits = chunks.filter((file) =>
        readFileSync(file, "utf8").includes("SUPABASE_SECRET_KEY"),
      );
      expect(hits.map((file) => path.relative(ROOT, file))).toEqual([]);
    },
  );
});
