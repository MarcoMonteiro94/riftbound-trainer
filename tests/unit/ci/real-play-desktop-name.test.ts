import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { needsE2E } from "../../../scripts/ci/ci-changes";
import { redFirstSpecs } from "../../../scripts/ci/red-first-specs";
import { scanSource } from "../../../scripts/play/check-no-injected-state";

const ROOT = path.resolve(__dirname, "../../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

function jobBlock(workflow: string, name: string): string {
  const marker = `\n  ${name}:\n`;
  const start = workflow.indexOf(marker);
  if (start < 0) return "";
  const rest = workflow.slice(start + marker.length);
  const next = rest.search(/\n {2}[a-z][a-z0-9-]*:\s*\n/);
  return next < 0 ? rest : rest.slice(0, next);
}

function ignores(project: { testIgnore?: string | RegExp | (string | RegExp)[] }): RegExp[] {
  const raw = project.testIgnore;
  const list = Array.isArray(raw) ? raw : raw === undefined ? [] : [raw];
  return list.filter((item): item is RegExp => item instanceof RegExp);
}

async function loadConfig(env: Record<string, string>) {
  vi.resetModules();
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
  const mod = await import("../../../playwright.config");
  return mod.default;
}

describe("desktop-only real-play specs declare it in the name (#1395)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("ignores *.desktop.spec.ts on mobile and keeps it on desktop", async () => {
    const config = await loadConfig({ CI: "1", E2E_REAL_PLAY: "1" });
    const projects = config.projects ?? [];
    const mobile = projects.find((project) => project.name === "mobile")!;
    const desktop = projects.find((project) => project.name === "desktop")!;
    const mobileIgnores = ignores(mobile);
    const desktopIgnores = ignores(desktop);
    for (const file of [
      "tests/e2e/real-play/x.desktop.spec.ts",
      "tests/e2e/other.desktop.spec.ts",
    ]) {
      expect(
        mobileIgnores.some((re) => re.test(file)),
        file,
      ).toBe(true);
      expect(
        desktopIgnores.some((re) => re.test(file)),
        file,
      ).toBe(false);
    }
    // A regular real-play spec is not hidden by the desktop-only rule.
    expect(mobileIgnores.some((re) => re.test("tests/e2e/real-play/regular.spec.ts"))).toBe(false);
  });

  it("red-first selects a new .desktop.spec.ts spec", () => {
    expect(
      redFirstSpecs([
        "tests/e2e/real-play/x.desktop.spec.ts",
        "tests/e2e/real-play/other.spec.ts",
        "tests/e2e/smoke.spec.ts",
        "tests/e2e/real-play/helper.ts",
        "docs/feature-map.md",
        "scripts/play/driver.ts",
      ]),
    ).toEqual(["tests/e2e/real-play/x.desktop.spec.ts", "tests/e2e/real-play/other.spec.ts"]);
  });

  it("runs the red-first job through the selection script", () => {
    const red = jobBlock(read(".github/workflows/ci.yml"), "red-first");
    expect(red).toContain("--diff-filter=AM HEAD^1 HEAD");
    expect(red).toContain("scripts/ci/red-first-specs.ts");
  });

  it("runs E2E when a .desktop.spec.ts changes and scans it like any real-play spec", () => {
    expect(needsE2E(["tests/e2e/real-play/x.desktop.spec.ts"])).toBe(true);
    const file = "tests/e2e/real-play/x.desktop.spec.ts";
    expect(
      scanSource(file, 'import { startMatch } from "../../../scripts/play/driver";\n'),
    ).toEqual([]);
    const violations = scanSource(file, 'await page.goto("/dev/table");\n');
    expect(violations.some((v) => v.rule === "no /dev/table")).toBe(true);
    expect(
      violations.some((v) => v.rule === "real-play spec must use the scripts/play driver"),
    ).toBe(true);
  });
});
