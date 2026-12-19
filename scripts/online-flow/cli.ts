/**
 * `pnpm online:flow`: bateria de auto-play online real (Quick match e/ou sala por código, 2
 * contextos desktop/mobile + espectador opcional). Sobe um servidor online próprio em memória
 * (ou usa `ONLINE_WS_URL`), joga pela UI real sem estado injetado e falha explicitamente em
 * travamento, overlay preso, dead-end ou erro de console/WS, coletando screenshot/trace/log.
 *
 *   pnpm online:flow [--flows quick,code] [--runs 1] [--seed 7] [--max-actions 60]
 *     [--spectator] [--headed] [--base-url http://localhost:3100] [--ws-url ws://...]
 *     [--port 3001] [--out out/online-flow/<timestamp>] [--fail-fast]
 *
 * Env: E2E_BASE_URL, ONLINE_WS_URL, ONLINE_PORT/ONLINE_E2E_PORT, ONLINE_STORE,
 *      ONLINE_FLOW_ACTION_TIMEOUT_MS, ONLINE_FLOW_STALL_TIMEOUT_MS.
 */

import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";
import { startOnlineFixture, type OnlineFixture } from "../../tests/e2e/online/fixture";
import {
  buildFlowReport,
  formatFlowReport,
  type FlowKind,
  type FlowMatchResult,
  type FlowMode,
  type ViewportName,
} from "./core";
import { runFlowMatch } from "./driver";

interface CliOptions {
  readonly baseUrl: string;
  readonly wsUrl: string | undefined;
  readonly port: number | undefined;
  readonly flows: readonly FlowKind[];
  readonly runs: number;
  readonly seed: number;
  readonly maxActions: number;
  readonly actionTimeoutMs: number;
  readonly stallTimeoutMs: number;
  readonly mode: FlowMode;
  readonly spectator: boolean;
  readonly headed: boolean;
  readonly failFast: boolean;
  readonly outDir: string;
}

const HELP = `Online flow harness (#933)

Usage: pnpm online:flow [options]

Options:
  --base-url <url>         App URL to drive (default: E2E_BASE_URL or http://localhost:3100)
  --ws-url <url>           Existing online WS URL; skips the own server fixture
  --port <n>               Port for the own online server fixture (default: 3001)
  --flows <list>           Comma-separated: quick,code (default: quick,code)
  --runs <n>               Repetitions per flow (default: 1; roles alternate desktop/mobile)
  --seed <n>               Base match/action seed (default: 7)
  --max-actions <n>        Gameplay actions before conceding (default: 60)
  --mode <greedy|random>   Deterministic action policy (default: greedy)
  --spectator              Also watch each room as a third context
  --no-spectator           Disable the spectator (default)
  --action-timeout-ms <n>  Max action->effect latency before a hang (default: 8000)
  --stall-timeout-ms <n>   Max time without action/lobby/setup progress (default: 15000)
  --out <dir>              Artifacts/report directory (default: out/online-flow/<timestamp>)
  --headed                 Show the browser (debugging only)
  --fail-fast              Stop the battery after the first failed match
  --help                   Show this help

Env: E2E_BASE_URL, ONLINE_WS_URL, ONLINE_PORT/ONLINE_E2E_PORT, ONLINE_STORE,
     ONLINE_FLOW_ACTION_TIMEOUT_MS, ONLINE_FLOW_STALL_TIMEOUT_MS.
`;

function parsePositiveInt(raw: string, name: string): number {
  if (!/^\d+$/.test(raw)) throw new Error(`${name} must be a non-negative integer, got "${raw}"`);
  const value = Number(raw);
  if (!Number.isSafeInteger(value)) throw new Error(`${name} is too large: "${raw}"`);
  return value;
}

function parseArgs(argv: readonly string[], env: NodeJS.ProcessEnv): CliOptions {
  const values = new Map<string, string>();
  const flags = new Set<string>();
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]!;
    if (!arg.startsWith("--")) throw new Error(`Unexpected argument: ${arg}`);
    const parts = arg.slice(2).split("=", 2);
    const flag = parts[0]!;
    const inline = parts[1];
    if (
      flag === "help" ||
      flag === "spectator" ||
      flag === "no-spectator" ||
      flag === "headed" ||
      flag === "fail-fast"
    ) {
      flags.add(flag);
      continue;
    }
    if (inline !== undefined) {
      values.set(flag, inline);
      continue;
    }
    const next = argv[index + 1];
    if (next === undefined) throw new Error(`Missing value for --${flag}`);
    values.set(flag, next);
    index += 1;
  }
  const rawFlows = values.get("flows") ?? "quick,code";
  const flows = rawFlows
    .split(",")
    .map((flow) => flow.trim())
    .filter((flow) => flow !== "");
  if (flows.length === 0 || flows.some((flow) => flow !== "quick" && flow !== "code")) {
    throw new Error(`--flows must be a comma-separated list of quick,code (got "${rawFlows}")`);
  }
  const mode = values.get("mode") ?? "greedy";
  if (mode !== "greedy" && mode !== "random") {
    throw new Error(`--mode must be greedy or random (got "${mode}")`);
  }
  const portText = values.get("port") ?? env.ONLINE_PORT ?? env.ONLINE_E2E_PORT;
  const port = portText === undefined ? undefined : parsePositiveInt(portText, "port");
  const runs = parsePositiveInt(values.get("runs") ?? "1", "runs");
  if (runs < 1) throw new Error("--runs must be at least 1");
  const defaultOut = path.join(
    "out",
    "online-flow",
    new Date().toISOString().replace(/[:.]/g, "-"),
  );
  return {
    baseUrl: (values.get("base-url") ?? env.E2E_BASE_URL ?? "http://localhost:3100").replace(
      /\/+$/,
      "",
    ),
    wsUrl: values.get("ws-url") ?? env.ONLINE_WS_URL,
    port,
    flows: flows as FlowKind[],
    runs,
    seed: parsePositiveInt(values.get("seed") ?? "7", "seed"),
    maxActions: parsePositiveInt(values.get("max-actions") ?? "60", "max-actions"),
    actionTimeoutMs:
      parsePositiveInt(
        values.get("action-timeout-ms") ?? env.ONLINE_FLOW_ACTION_TIMEOUT_MS ?? "8000",
        "action-timeout-ms",
      ) || 8000,
    stallTimeoutMs:
      parsePositiveInt(
        values.get("stall-timeout-ms") ?? env.ONLINE_FLOW_STALL_TIMEOUT_MS ?? "15000",
        "stall-timeout-ms",
      ) || 15000,
    mode,
    spectator: flags.has("spectator") ? true : flags.has("no-spectator") ? false : false,
    headed: flags.has("headed"),
    failFast: flags.has("fail-fast"),
    outDir: values.get("out") ?? defaultOut,
  };
}

async function checkAppReachable(baseUrl: string): Promise<void> {
  const url = `${baseUrl}/online`;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(8_000) });
    if (!response.ok) throw new Error(`status ${response.status}`);
  } catch (error) {
    throw new Error(
      `App is not reachable at ${url} (${error instanceof Error ? error.message : String(error)}). Start the production build (pnpm build && pnpm start --port 3100) or set E2E_BASE_URL.`,
    );
  }
}

async function main(): Promise<void> {
  if (process.argv.includes("--help") || process.argv.includes("-h")) {
    process.stdout.write(HELP);
    return;
  }
  const options = parseArgs(process.argv.slice(2), process.env);
  await checkAppReachable(options.baseUrl);
  fs.mkdirSync(options.outDir, { recursive: true });

  let fixture: OnlineFixture | null = null;
  let wsUrl = options.wsUrl;
  if (wsUrl === undefined) {
    try {
      fixture = await startOnlineFixture({
        ...(options.port === undefined ? {} : { port: options.port }),
        env: { ONLINE_STORE: process.env.ONLINE_STORE ?? "memory" },
      });
      wsUrl = fixture.wsUrl;
    } catch (error) {
      throw new Error(
        `Could not start the own online server${options.port === undefined ? "" : ` on port ${options.port}`}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  if (wsUrl.trim() === "") throw new Error("ONLINE_WS_URL/--ws-url is empty");

  const startedDate = Date.now();
  const startedAt = new Date(startedDate).toISOString();
  const browser = await chromium.launch({ headless: !options.headed });
  const results: FlowMatchResult[] = [];
  try {
    let stop = false;
    for (const flow of options.flows) {
      for (let run = 1; run <= options.runs && !stop; run += 1) {
        const even = (run - 1) % 2 === 0;
        const p1: ViewportName = even ? "desktop" : "mobile";
        const p2: ViewportName = even ? "mobile" : "desktop";
        const artifactDir = path.join(options.outDir, `match-${flow}-${run}`);
        console.log(`online:flow ${flow} #${run} (${p1} vs ${p2})...`);
        const result = await runFlowMatch(browser, {
          flow,
          run,
          baseUrl: options.baseUrl,
          wsUrl,
          seed: options.seed + (run - 1),
          p1,
          p2,
          spectator: options.spectator,
          maxActions: options.maxActions,
          actionTimeoutMs: options.actionTimeoutMs,
          stallTimeoutMs: options.stallTimeoutMs,
          mode: options.mode,
          artifactDir,
          serverLogs: fixture === null ? undefined : () => fixture!.logs(),
        });
        results.push(result);
        const hang = result.hang;
        console.log(
          `  -> ${result.status}${hang === null ? ` (${result.endedBy})` : ` HANG ${hang.kind} step ${hang.step}`} · ${result.actions} actions · ${(result.durationMs / 1000).toFixed(1)}s`,
        );
        if (options.failFast && result.status !== "completed") stop = true;
      }
    }
  } finally {
    await browser.close().catch(() => {});
    if (fixture !== null) await fixture.stop().catch(() => {});
  }

  const report = buildFlowReport(
    results,
    {
      baseUrl: options.baseUrl,
      wsUrl,
      seed: options.seed,
      maxActions: options.maxActions,
      actionTimeoutMs: options.actionTimeoutMs,
      stallTimeoutMs: options.stallTimeoutMs,
      spectator: options.spectator,
      fixturePort: fixture === null ? null : fixture.port,
      startedAt,
    },
    Date.now() - startedDate,
  );
  const reportPath = path.join(options.outDir, "report.json");
  fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
  const summary = formatFlowReport(report);
  fs.writeFileSync(path.join(options.outDir, "summary.txt"), `${summary}\n`);
  console.log("");
  console.log(summary);
  console.log(`report: ${reportPath}`);
  if (report.failedMatches > 0 || report.completedMatches === 0) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(`online:flow failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
