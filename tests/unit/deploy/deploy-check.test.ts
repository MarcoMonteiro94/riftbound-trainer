import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  compareMigrations,
  compareWsVersion,
  fetchOnlineVersion,
  isServerCodePath,
  parseJournal,
  redactSecrets,
  runDeployCheck,
  sanitizeError,
  serverFilesChanged,
  type DeployCheckDeps,
} from "../../../scripts/deploy/check-deploy";

const ROOT = path.resolve(__dirname, "../../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");
const journal = parseJournal(read("supabase/migrations/meta/_journal.json"));
const MAIN_SHA = "b".repeat(40);
const OLD_SHA = "a".repeat(40);

function deps(overrides: Partial<DeployCheckDeps> = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const base: DeployCheckDeps = {
    journal,
    mainSha: MAIN_SHA,
    readAppliedMigrations: async () => journal.map((entry) => entry.when),
    fetchWsVersion: async () => MAIN_SHA,
    readChangedFiles: async () => [],
    write: (line) => out.push(line),
    writeError: (line) => err.push(line),
    ...overrides,
  };
  return { base, out, err };
}

describe("deploy:check comparison (#1229)", () => {
  it("reports migrations in sync when every journal entry is applied", () => {
    const result = compareMigrations(
      journal,
      journal.map((entry) => entry.when),
    );
    expect(result.total).toBe(journal.length);
    expect(result.applied).toBe(journal.length);
    expect(result.missing).toEqual([]);
  });

  it("lists the migrations missing from drizzle.__drizzle_migrations", () => {
    const applied = journal.slice(0, 10).map((entry) => entry.when);
    const result = compareMigrations(journal, applied);
    expect(result.missing.map((entry) => entry.tag)).toEqual([
      "0010_room_decks",
      "0011_useful_marauders",
      "0012_ranked_1500",
      "0013_feedback",
      "0014_history_details",
      "0015_account_invites",
      "0016_personas_1316",
      "0017_persona_versions_1318",
      "0018_match_replays_1364",
      "0019_persona_measurements_1365",
      "0020_persona_measurements_1393",
      "0021_match_replay_steps_1440",
      "0022_drop_guest_decks_1463",
      "0023_private_feedback_shots_1465",
      "0024_match_series_games_1487",
    ]);
  });

  it("treats matching SHAs as current and a differing SHA as behind only with server changes", () => {
    expect(
      compareWsVersion({ wsVersion: MAIN_SHA, mainSha: MAIN_SHA, changedFiles: [] }).status,
    ).toBe("current");

    const behind = compareWsVersion({
      wsVersion: OLD_SHA,
      mainSha: MAIN_SHA,
      changedFiles: ["docs/DEPLOY.md", "src/server/online/server.ts"],
    });
    expect(behind.status).toBe("behind");
    expect(behind.changedServerFiles).toEqual(["src/server/online/server.ts"]);

    const nonServer = compareWsVersion({
      wsVersion: OLD_SHA,
      mainSha: MAIN_SHA,
      changedFiles: ["docs/DEPLOY.md", "src/app/page.tsx", "tests/e2e/smoke.spec.ts"],
    });
    expect(nonServer.status).toBe("current");
    expect(nonServer.differs).toBe(true);
    expect(nonServer.changedServerFiles).toEqual([]);
  });

  it("treats an unknown WS version as not up to date", () => {
    const result = compareWsVersion({ wsVersion: "unknown", mainSha: MAIN_SHA, changedFiles: [] });
    expect(result.status).toBe("unknown");
    expect(serverFilesChanged(["src/lib/sim/online/protocol.ts", "README.md"])).toEqual([
      "src/lib/sim/online/protocol.ts",
    ]);
  });

  it("exits 0 with OK when migrations and the WS server are current", async () => {
    const { base, out, err } = deps();
    const result = await runDeployCheck(base);
    expect(result.exitCode).toBe(0);
    expect(result.report?.upToDate).toBe(true);
    expect(out.join("\n")).toContain("migrations up to date");
    expect(out.join("\n")).toContain("WS up to date");
    expect(out.join("\n")).toContain("deploy:check: OK");
    expect(err).toEqual([]);
  });

  it("exits non-zero and lists missing migrations", async () => {
    const { base, out, err } = deps({
      readAppliedMigrations: async () => journal.slice(0, 10).map((entry) => entry.when),
    });
    const result = await runDeployCheck(base);
    expect(result.exitCode).toBe(1);
    const text = err.join("\n");
    for (const tag of [
      "0010_room_decks",
      "0011_useful_marauders",
      "0012_ranked_1500",
      "0013_feedback",
      "0014_history_details",
      "0015_account_invites",
      "0016_personas_1316",
      "0017_persona_versions_1318",
      "0018_match_replays_1364",
      "0019_persona_measurements_1365",
      "0020_persona_measurements_1393",
      "0021_match_replay_steps_1440",
      "0022_drop_guest_decks_1463",
      "0023_private_feedback_shots_1465",
      "0024_match_series_games_1487",
    ])
      expect(text).toContain(tag);
    expect(text).toContain("missing migrations (15 of 25)");
    expect(out.join("\n")).not.toContain("deploy:check: OK");
  });

  it("exits non-zero when the WS server is behind on server code", async () => {
    const { base, err } = deps({
      fetchWsVersion: async () => OLD_SHA,
      readChangedFiles: async () => ["src/server/online/server.ts", "docs/DEPLOY.md"],
    });
    const result = await runDeployCheck(base);
    expect(result.exitCode).toBe(1);
    expect(err.join("\n")).toContain("WS is behind main");
    expect(err.join("\n")).toContain(`deployed ${OLD_SHA}`);
    expect(err.join("\n")).toContain("src/server/online/server.ts");
  });

  it("exits non-zero when the WS reports unknown", async () => {
    const { base, err } = deps({ fetchWsVersion: async () => "unknown" });
    const result = await runDeployCheck(base);
    expect(result.exitCode).toBe(1);
    expect(err.join("\n")).toContain("WS version is unknown");
  });

  it("fails with a clear error code and no secrets on a database connection error", async () => {
    const { base, out, err } = deps({
      readAppliedMigrations: async () => {
        throw new Error(
          "connect failed for postgresql://postgres:supersecret@db.example.com:5432/postgres?sslmode=require password=supersecret",
        );
      },
    });
    const result = await runDeployCheck(base);
    expect(result.exitCode).toBe(2);
    const text = `${out.join("\n")}\n${err.join("\n")}`;
    expect(text).toContain("database connection error");
    expect(text).not.toContain("supersecret");
    expect(text).not.toContain("postgresql://postgres");
  });

  it("fails with a clear error code on a WS connection error", async () => {
    const { base, err } = deps({
      fetchWsVersion: async () => {
        throw new Error("getaddrinfo ENOTFOUND ws.example.com");
      },
    });
    const result = await runDeployCheck(base);
    expect(result.exitCode).toBe(2);
    expect(err.join("\n")).toContain("WS connection error");
  });

  it("sanitizes connection URLs and password/token fields", () => {
    expect(redactSecrets("postgres://u:secret@host/db password=abc token=xyz")).toBe(
      "postgres://<redacted> password=<redacted> token=<redacted>",
    );
    expect(sanitizeError(new Error("boom token=xyz\n    at stack"))).toBe("boom token=<redacted>");
  });
});

describe("server bundle coverage (#1229, #1359)", () => {
  async function buildOnline() {
    const { build } = await import("esbuild");
    return build({
      entryPoints: ["src/server/online/main.ts"],
      bundle: true,
      platform: "node",
      format: "cjs",
      target: "node22",
      alias: { "@": "./src" },
      write: false,
      metafile: true,
      define: { __ONLINE_BUILD_SHA__: JSON.stringify("test") },
      logLevel: "silent",
    });
  }

  it("treats every source file bundled into the online server as server code", async () => {
    const result = await buildOnline();
    const sources = Object.keys(result.metafile?.inputs ?? {}).filter(
      (file) => file.startsWith("src/") || file.startsWith("scripts/"),
    );
    expect(sources.length).toBeGreaterThan(0);
    expect(sources.filter((file) => !isServerCodePath(file))).toEqual([]);
  });

  it("bundles Immer's ESM build, not the CJS build whose production file renames the internal fields (#1359)", async () => {
    const result = await buildOnline();
    const inputs = Object.keys(result.metafile?.inputs ?? {});
    const immer = inputs.filter((file) => file.includes("node_modules/immer/"));
    expect(immer).toHaveLength(1);
    expect(immer[0]).toMatch(/\/dist\/immer\.mjs$/);
  });
});

describe("deploy:check WS version fetch", () => {
  it("reads the JSON version and treats a missing /version endpoint as unknown", async () => {
    const ok = await fetchOnlineVersion(
      "https://ws.example.com/",
      async () => new Response(JSON.stringify({ version: MAIN_SHA }), { status: 200 }),
    );
    expect(ok).toBe(MAIN_SHA);

    const missing = await fetchOnlineVersion(
      "https://ws.example.com",
      async () => new Response(JSON.stringify({ error: "not_found" }), { status: 404 }),
    );
    expect(missing).toBe("unknown");
  });
});

describe("release workflow (#1229)", () => {
  const workflow = read(".github/workflows/release.yml");

  it("is manual-only and runs check, migrations, then Fly deploy with the SHA", () => {
    expect(workflow).toContain("workflow_dispatch:");
    expect(workflow).not.toMatch(/^\s+(push|pull_request|schedule):/m);
    const check = workflow.indexOf("pnpm deploy:check");
    const migrate = workflow.indexOf("pnpm db:migrate");
    const deploy = workflow.indexOf("flyctl deploy");
    expect(check).toBeGreaterThan(-1);
    expect(migrate).toBeGreaterThan(check);
    expect(deploy).toBeGreaterThan(migrate);
    expect(workflow).toContain("--build-arg GIT_SHA=${{ github.sha }}");
    expect(workflow).toContain("secrets.DIRECT_DATABASE_URL");
    expect(workflow).toContain("secrets.FLY_API_TOKEN");
    expect(workflow).toContain("Missing required secrets");
  });
});
