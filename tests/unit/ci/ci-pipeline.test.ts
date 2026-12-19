import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const ROOT = path.resolve(__dirname, "../../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

function jobNames(workflow: string): string[] {
  const names: string[] = [];
  const jobs = workflow.slice(workflow.indexOf("\njobs:"));
  for (const line of jobs.split("\n")) {
    const match = line.match(/^ {2}([a-z][a-z0-9-]*):\s*$/);
    if (match) names.push(match[1]!);
  }
  return names;
}

function jobBlock(workflow: string, name: string): string {
  const marker = `\n  ${name}:\n`;
  const start = workflow.indexOf(marker);
  if (start < 0) return "";
  const rest = workflow.slice(start + marker.length);
  const next = rest.search(/\n {2}[a-z][a-z0-9-]*:\s*\n/);
  return next < 0 ? rest : rest.slice(0, next);
}

describe("CI pipeline (#882)", () => {
  const workflow = read(".github/workflows/ci.yml");

  it("merges the fast checks into one job to free runner slots", () => {
    expect(jobNames(workflow)).toEqual(
      expect.arrayContaining(["checks", "test", "e2e", "e2e-real-play"]),
    );
    for (const gone of ["lint", "typecheck", "build", "test-db", "e2e-online", "e2e-property"])
      expect(jobNames(workflow)).not.toContain(gone);
    const checks = jobBlock(workflow, "checks");
    for (const step of [
      "pnpm format:check",
      "pnpm lint",
      "pnpm check:real-play",
      "pnpm typecheck",
      "pnpm test:db",
      "pnpm build",
      "pnpm test:e2e:online",
      "name: online-report",
      "pnpm test:e2e:property",
      "name: property-failures",
    ])
      expect(checks).toContain(step);
  });

  it("shards the Vitest job into four shards (#915)", () => {
    const test = jobBlock(workflow, "test");
    expect(test).toMatch(/matrix:\s*\n\s*shard:\s*\[1,\s*2,\s*3,\s*4\]/);
    expect(test).toContain("--shard=${{ matrix.shard }}/4");
    expect(test).toContain("test (${{ matrix.shard }}/4)");
    expect(test).toContain("fail-fast: false");
  });

  it("shards desktop smoke into three balanced shards and keeps the other suites intact (#915)", () => {
    const e2e = jobBlock(workflow, "e2e");
    expect(e2e).toContain("--project=desktop --shard=1/3");
    expect(e2e).toContain("--project=desktop --shard=2/3");
    expect(e2e).toContain("--project=desktop --shard=3/3");
    // O 1/3 pega os specs mais pesados; os pesos movem testes para 2/3 e 3/3.
    expect(e2e.match(/weights: "138:195:195"/g)).toHaveLength(3);
    expect(e2e).toContain("PWTEST_SHARD_WEIGHTS=${{ matrix.weights }} pnpm exec playwright test");
    expect(e2e).toContain("--project=mobile --project=no-db");
    expect(e2e).toContain("fail-fast: false");
    expect(e2e).toContain("name: playwright-traces-${{ matrix.slug }}");
  });

  it("shards real play in two per viewport (#915)", () => {
    const real = jobBlock(workflow, "e2e-real-play");
    for (const project of ["desktop", "mobile"])
      for (const shard of [1, 2]) {
        expect(real).toContain(`project: ${project}`);
        expect(real).toContain(`shard: ${shard}`);
        expect(real).toContain(`slug: ${project}-${shard}`);
      }
    // O shard 2/2 do desktop ficou mais pesado; o peso desloca testes para o 1/2.
    expect(real.match(/weights: "63:55"/g)).toHaveLength(2);
    expect(real).toContain(
      "PWTEST_SHARD_WEIGHTS=${{ matrix.weights }} pnpm exec playwright test tests/e2e/real-play --project=${{ matrix.project }} --shard=${{ matrix.shard }}/2",
    );
    expect(real).toContain('E2E_WORKERS: "4"');
    expect(real).toContain("fail-fast: false");
    expect(real).not.toContain("retry");
  });

  it("keeps the real-play proof screenshots as an artifact", () => {
    const real = jobBlock(workflow, "e2e-real-play");
    expect(real).toContain("if: always()");
    expect(real).toContain("name: real-play-report-${{ matrix.slug }}");
    expect(real).toContain("path: playwright-report/");
    expect(real).toContain('E2E_REAL_PLAY: "1"');
  });
});

describe("Playwright CI parallelism (#882)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  async function loadConfig(env: Record<string, string>) {
    vi.resetModules();
    for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
    const mod = await import("../../../playwright.config");
    return mod.default;
  }

  it("runs the smoke, property and real-play suites with parallel workers on CI", async () => {
    const config = await loadConfig({ CI: "1", E2E_REAL_PLAY: "1" });
    expect(config.workers).toBe(3);
    expect(config.retries).toBe(0);
    expect(config.fullyParallel).toBe(true);
  });

  it("keeps the online suite serial because its fixture owns a fixed port", async () => {
    const config = await loadConfig({ CI: "1", E2E_ONLINE: "1" });
    expect(config.workers).toBe(1);
  });

  it("lets a job override the worker count (real play uses 4)", async () => {
    const config = await loadConfig({ CI: "1", E2E_REAL_PLAY: "1", E2E_WORKERS: "4" });
    expect(config.workers).toBe(4);
  });

  it("records real-play video, trace and screenshots only on failure", async () => {
    const { realPlayUse } = await import("../../../tests/e2e/real-play/support");
    expect(realPlayUse.video).toBe("retain-on-failure");
    expect(realPlayUse.trace).toBe("retain-on-failure");
    expect(realPlayUse.screenshot).toBe("only-on-failure");
    expect(realPlayUse.deviceScaleFactor).toBe(2);
  });
});
