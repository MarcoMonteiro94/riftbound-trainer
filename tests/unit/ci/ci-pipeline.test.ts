import { readdirSync, readFileSync } from "node:fs";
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

describe("CI pipeline (#882/#1074)", () => {
  const workflow = read(".github/workflows/ci.yml");

  it("cancels superseded runs only on PRs and lets main runs finish (#1226)", () => {
    expect(workflow).toContain("cancel-in-progress: ${{ github.event_name == 'pull_request' }}");
    expect(workflow).not.toContain("cancel-in-progress: true");
  });

  it("starts every heavy job only after the fast checks gate (#1226)", () => {
    for (const job of ["property", "online", "test", "e2e", "e2e-real-play", "red-first"]) {
      expect(jobBlock(workflow, job), job).toMatch(/^ {4}needs: checks$/m);
    }
  });

  it("skips E2E jobs on docs-only PRs without path filters that leave checks pending (#1226)", () => {
    expect(workflow).not.toMatch(/^ {4}paths:/m);
    const checks = jobBlock(workflow, "checks");
    expect(checks).toContain("outputs:");
    expect(checks).toContain("e2e: ${{ steps.changes.outputs.e2e }}");
    expect(checks).toContain("scripts/ci/ci-changes.ts");
    for (const job of ["property", "online", "e2e", "e2e-real-play", "red-first"]) {
      expect(jobBlock(workflow, job), job).toContain("needs.checks.outputs.e2e == 'true'");
    }
    // Unit tests still run on docs-only PRs (they guard CODEMAP and the docs themselves).
    expect(jobBlock(workflow, "test")).not.toContain("needs.checks.outputs.e2e");
  });

  it("keeps the fast checks in one short job and builds once for E2E (#1226)", () => {
    expect(jobNames(workflow)).toEqual(
      expect.arrayContaining(["checks", "property", "online", "test", "e2e", "e2e-real-play"]),
    );
    for (const gone of ["lint", "typecheck", "build", "test-db", "e2e-online", "e2e-property"])
      expect(jobNames(workflow)).not.toContain(gone);
    const checks = jobBlock(workflow, "checks");
    expect(checks).toContain("timeout-minutes: 10");
    for (const step of [
      "pnpm format:check",
      "pnpm lint",
      "pnpm check:real-play",
      "pnpm typecheck",
      "pnpm test:db",
    ])
      expect(checks).toContain(step);
    // O build fica no checks, condicionado ao PR precisar de E2E, e vai como artefato.
    expect(checks).toContain("if: steps.changes.outputs.e2e == 'true'");
    expect(checks).toContain("NEXT_PUBLIC_E2E=1 pnpm build");
    expect(checks).toContain("name: next-build");
    expect(checks).not.toContain("pnpm exec playwright");
    expect(checks).not.toContain("pnpm test:e2e:online");
    expect(checks).not.toContain("pnpm test:e2e:property");
  });

  it("reuses the build artifact in every Playwright job instead of rebuilding (#1226)", () => {
    for (const job of ["property", "online", "e2e", "e2e-real-play"]) {
      const block = jobBlock(workflow, job);
      expect(block, job).toContain("actions/download-artifact@v4");
      expect(block, job).toContain("name: next-build");
      expect(block, job).toContain("tar -xzf next-build.tgz");
      expect(block, job).not.toContain("pnpm build");
    }
  });

  it("runs property in its own short job (#1074)", () => {
    const property = jobBlock(workflow, "property");
    expect(property).toContain("timeout-minutes: 10");
    expect(property).toContain("pnpm exec playwright install --with-deps chromium");
    expect(property).toContain("pnpm test:e2e:property");
    expect(property).toContain('E2E_WORKERS: "4"');
    expect(property).toContain('PROP_SEED: "7"');
    expect(property).toContain("name: property-failures");
  });

  it("shards the serial online E2E in three balanced jobs (#1074/#1226/#1456)", () => {
    const online = jobBlock(workflow, "online");
    expect(online).toContain("timeout-minutes: 12");
    expect(online.match(/weights: "58:44:74"/g)).toHaveLength(3);
    expect(online).not.toContain("55:45");
    expect(online).toContain(
      "PWTEST_SHARD_WEIGHTS=${{ matrix.weights }} pnpm exec playwright test tests/e2e/online --project=online ${{ matrix.args }}",
    );
    expect(online).toContain("online (${{ matrix.name }})");
    for (const shard of [1, 2, 3]) {
      expect(online).toContain(`name: "${shard}/3"`);
      expect(online).toContain(`slug: "${shard}"`);
      expect(online).toContain(
        `args: --shard=${shard}/3 --grep-invert=spectator.joins.a.long.match`,
      );
    }
    expect(online).toContain("args: --grep=spectator.joins.a.long.match");
    expect(online).toContain("pnpm db:migrate");
    expect(online).toContain("name: online-report-${{ matrix.slug }}");
    expect(online).toContain("fail-fast: false");
  });

  it("caps every job timeout at 15 minutes, keeping checks online/property short", () => {
    const timeouts = [...workflow.matchAll(/^ {4}timeout-minutes: (\d+)$/gm)].map((m) =>
      Number(m[1]),
    );
    expect(timeouts.length).toBeGreaterThanOrEqual(7);
    expect(Math.max(...timeouts)).toBeLessThanOrEqual(15);
  });

  it("shards the Vitest job into four shards (#1391)", () => {
    const test = jobBlock(workflow, "test");
    expect(test).toMatch(/matrix:\s*\n\s*shard:\s*\[1,\s*2,\s*3,\s*4\]/);
    expect(test).toContain("--shard=${{ matrix.shard }}/4");
    expect(test).toContain("test (${{ matrix.shard }}/4)");
    expect(test).toContain("timeout-minutes: 12");
    expect(test).toContain("fail-fast: false");
  });

  it("shards desktop smoke into five balanced shards and keeps mobile in two jobs (#915/#1226/#1395/#1495)", () => {
    const e2e = jobBlock(workflow, "e2e");
    for (const shard of [1, 2, 3, 4, 5]) {
      expect(e2e).toContain(`--project=desktop --shard=${shard}/5`);
      expect(e2e).toContain(`slug: desktop-${shard}`);
    }
    // Mediana de 10 runs verdes de 24/12: 1.008 ativos/1.026 testes, ~4.052 s
    // somados; cada shard fica com ~794-847 s de teste (~6 min de job com preparo) (#1495).
    expect(e2e.match(/weights: "160:285:195:171:197"/g)).toHaveLength(5);
    expect(e2e).not.toContain("208:323:229:225");
    expect(e2e).not.toContain("295:234:192:264");
    expect(e2e).not.toContain("desktop 1/4");
    expect(e2e).not.toContain("desktop 1/3");
    expect(e2e).not.toContain("138:208:182");
    expect(e2e).toContain("PWTEST_SHARD_WEIGHTS=${{ matrix.weights }} pnpm exec playwright test");
    expect(e2e).toContain("args: --project=mobile --project=no-db --shard=1/2");
    expect(e2e).toContain("args: --project=mobile --project=no-db --shard=2/2");
    expect(e2e.match(/weights: "490:350"/g)).toHaveLength(2);
    expect(e2e).toContain("fail-fast: false");
    expect(e2e).toContain("name: playwright-traces-${{ matrix.slug }}");
  });

  it("shards real play in three jobs combining desktop and mobile (#915/#1226/#1495)", () => {
    const real = jobBlock(workflow, "e2e-real-play");
    for (const shard of [1, 2, 3]) {
      expect(real).toContain(`slug: combo-${shard}`);
      expect(real).toContain(`args: --project=desktop --project=mobile --shard=${shard}/3`);
    }
    // Mediana de 10 runs verdes de 24/12: 219 testes, ~3.037 s somados, ~1.010-1.017 s
    // de teste por shard (~5 min de job com preparo e 4 workers) (#1495).
    expect(real.match(/weights: "69:78:72"/g)).toHaveLength(3);
    expect(real).not.toContain("89:106");
    expect(real).not.toContain("33:67");
    expect(real).not.toContain("project: mobile");
    expect(real).not.toContain("--project=${{ matrix.project }}");
    expect(real).toContain(
      "PWTEST_SHARD_WEIGHTS=${{ matrix.weights }} pnpm exec playwright test tests/e2e/real-play ${{ matrix.args }}",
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

  it("compares red-first against the merged main commit (#1358)", () => {
    const red = jobBlock(workflow, "red-first");
    expect(red).toContain("--diff-filter=AM HEAD^1 HEAD");
    expect(red).toContain("git checkout HEAD^1 -- src supabase tests/unit tools");
    expect(red).not.toContain("origin/main");
  });

  it("builds main's tools, scripts and configs while keeping this PR's E2E harness (#1426)", () => {
    const red = jobBlock(workflow, "red-first");
    expect(red).toContain("rm -rf src supabase tests/unit tools");
    expect(red).toContain("find scripts -mindepth 1 -maxdepth 1 ! -name play -exec rm -rf {} +");
    expect(red).toContain("git ls-tree --name-only HEAD^1 -- scripts/");
    expect(red).toContain("package.json pnpm-lock.yaml tsconfig.json next.config.ts");
    expect(red).toContain("drizzle.config.ts vitest.config.ts vitest.db.config.ts");
    expect(red).not.toContain("rm -rf src supabase tests/unit tools tests/e2e");
    expect(red).not.toContain("rm -rf src supabase tests/unit tools scripts");
    expect(red).not.toContain("checkout HEAD^1 -- tests/e2e");
    expect(red).not.toContain("checkout HEAD^1 -- scripts/play");
    expect(red).not.toContain("checkout HEAD^1 -- playwright.config.ts");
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

  function ignores(project: { testIgnore?: string | RegExp | (string | RegExp)[] }): RegExp[] {
    const raw = project.testIgnore;
    const list = Array.isArray(raw) ? raw : raw === undefined ? [] : [raw];
    return list.filter((item): item is RegExp => item instanceof RegExp);
  }

  it("runs the smoke, property and real-play suites with parallel workers on CI", async () => {
    const config = await loadConfig({ CI: "1", E2E_REAL_PLAY: "1" });
    expect(config.workers).toBe(3);
    expect(config.retries).toBe(0);
    expect(config.fullyParallel).toBe(true);
  });

  it("runs the online suite with two isolated workers (#1226)", async () => {
    const config = await loadConfig({ CI: "1", E2E_ONLINE: "1" });
    expect(config.workers).toBe(2);
  });

  it("gives each online worker its own server port and disjoint account slice (#1226)", async () => {
    vi.resetModules();
    vi.stubEnv("TEST_WORKER_INDEX", "0");
    const w0 = await import("../../../tests/e2e/online/fixture");
    expect(w0.fixtureWsUrl()).toBe("ws://127.0.0.1:3001/ws");
    const account0 = w0.nextTestAuthState();

    vi.resetModules();
    vi.stubEnv("TEST_WORKER_INDEX", "1");
    const w1 = await import("../../../tests/e2e/online/fixture");
    expect(w1.fixtureWsUrl()).toBe("ws://127.0.0.1:3002/ws");
    const account1 = w1.nextTestAuthState();

    expect(new Set([account0, account1]).size).toBe(2);
    expect(account1).toMatch(/account-\d+\.json$/);
  });

  it("runs viewport-neutral real-play rule proofs only on desktop (#1226)", async () => {
    const config = await loadConfig({ CI: "1", E2E_REAL_PLAY: "1" });
    const projects = config.projects ?? [];
    const mobile = projects.find((project) => project.name === "mobile")!;
    const desktop = projects.find((project) => project.name === "desktop")!;
    const mobileIgnores = ignores(mobile);
    const desktopIgnores = ignores(desktop);
    expect(mobileIgnores.some((re) => re.test("tests/e2e/real-play/meta-top-cards.spec.ts"))).toBe(
      true,
    );
    expect(desktopIgnores.some((re) => re.test("tests/e2e/real-play/meta-top-cards.spec.ts"))).toBe(
      false,
    );
    // Phone layout and touch proofs keep running on mobile.
    for (const file of [
      "tests/e2e/real-play/mobile-preview-1045.spec.ts",
      "tests/e2e/real-play/battlefield-preview-981.spec.ts",
      "tests/e2e/real-play/hand-layout-1073.spec.ts",
      "tests/e2e/real-play/issue-914-mobile-peek-detail.spec.ts",
    ]) {
      expect(
        mobileIgnores.some((re) => re.test(file)),
        file,
      ).toBe(false);
    }
  });

  it("skips duplicated viewport-neutral smoke specs on mobile (#1226)", async () => {
    const config = await loadConfig({ CI: "1" });
    const projects = config.projects ?? [];
    const mobile = projects.find((project) => project.name === "mobile")!;
    const desktop = projects.find((project) => project.name === "desktop")!;
    const mobileIgnores = ignores(mobile);
    const desktopIgnores = ignores(desktop);
    for (const file of ["accelerate.spec.ts", "you-stats.spec.ts"]) {
      const full = `tests/e2e/${file}`;
      expect(
        mobileIgnores.some((re) => re.test(full)),
        file,
      ).toBe(true);
      expect(
        desktopIgnores.some((re) => re.test(full)),
        file,
      ).toBe(false);
    }
    // Layout/overflow/position proofs stay in the phone project (#1226 review).
    for (const file of [
      "card-art.spec.ts",
      "card-library-errors-814.spec.ts",
      "cosmetics-1019.spec.ts",
      "decks.spec.ts",
      "facedown-click-771.spec.ts",
      "guards.spec.ts",
      "history-timeline.spec.ts",
      "hot-seat.spec.ts",
      "lifecycle.spec.ts",
      "mobile-polish-499.spec.ts",
      "offline-cross-account-1180.spec.ts",
      "play-priority-1026.spec.ts",
      "practice-error-focus-913.spec.ts",
      "pwa-root-cache-1121.spec.ts",
      "setup-cta-contrast-1067.spec.ts",
      "table.spec.ts",
      "token-placeholder.spec.ts",
      "tutorial.spec.ts",
      "undo-redo.spec.ts",
    ]) {
      const full = `tests/e2e/${file}`;
      expect(
        mobileIgnores.some((re) => re.test(full)),
        file,
      ).toBe(false);
      expect(
        desktopIgnores.some((re) => re.test(full)),
        file,
      ).toBe(false);
    }
    // Phone layout, overlay matrix and the trash modal's phone viewports stay on mobile.
    for (const file of [
      "trash-viewer-1080.spec.ts",
      "overlay-matrix-practice.spec.ts",
      "visual-qa.spec.ts",
      "board-fit.spec.ts",
      "piles.spec.ts",
    ]) {
      const full = `tests/e2e/${file}`;
      expect(
        mobileIgnores.some((re) => re.test(full)),
        file,
      ).toBe(false);
    }
  });

  it("keeps online video, trace and screenshots only on failure (#1226)", () => {
    const dir = path.join(ROOT, "tests/e2e/online");
    for (const name of readdirSync(dir)) {
      if (!name.endsWith(".spec.ts")) continue;
      const source = readFileSync(path.join(dir, name), "utf8");
      expect(source, name).not.toMatch(/(?:video|trace|screenshot): "(?:on|off)"/);
    }
  });

  it("waits for a single loading skeleton before measuring it (#1410)", () => {
    const source = read("tests/e2e/play-states-1301.spec.ts");
    const count = source.indexOf('expect(page.getByTestId("play-loading")).toHaveCount(1)');
    const visible = source.indexOf('expect(page.getByTestId("play-loading")).toBeVisible()');
    expect(count).toBeGreaterThan(-1);
    expect(visible).toBeGreaterThan(count);
    expect(source).not.toContain('getByTestId("play-loading").first()');
  });

  it("caps the flaky dialog test at 60s and keeps a trace on its first failure (#1410)", () => {
    const source = read("tests/e2e/dialogs-r3.spec.ts");
    expect(source).toMatch(/^test\.use\(\{ trace: "retain-on-failure" \}\);$/m);
    const start = source.indexOf('test("deck leave and delete confirmations');
    expect(start).toBeGreaterThan(-1);
    const block = source.slice(start, source.indexOf("\ntest(", start + 1));
    expect(block).toContain("test.setTimeout(60_000);");
    expect(block).not.toContain("240_000");
  });

  it("lets a job override the worker count (real play uses 4)", async () => {
    const config = await loadConfig({ CI: "1", E2E_REAL_PLAY: "1", E2E_WORKERS: "4" });
    expect(config.workers).toBe(4);
  });

  it("keeps proof screenshots on failure without recording video/trace (#1226)", async () => {
    const { realPlayUse } = await import("../../../tests/e2e/real-play/support");
    expect(realPlayUse.video).toBe("off");
    expect(realPlayUse.trace).toBe("off");
    expect(realPlayUse.screenshot).toBe("only-on-failure");
    expect(realPlayUse.deviceScaleFactor).toBe(2);
  });
});
