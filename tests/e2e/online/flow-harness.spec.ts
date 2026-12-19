/**
 * Harness online flow (#933) no CI: versão curta e determinística (2 partidas reais, seed 7,
 * decks fixos por starter no lobby, sem estado injetado), uma Quick match desktop × mobile e uma
 * sala por código mobile × desktop com espectador. Dirige a UI real com `scripts/online-flow`;
 * qualquer travamento (sem progresso, dead-end, overlay preso, erro de console/WS) falha o teste
 * com URL, seq, screenshot, trace, log e relatório resumido.
 */

import fs from "node:fs";
import path from "node:path";
import { expect, test, type Browser, type TestInfo } from "@playwright/test";
import {
  buildFlowReport,
  formatFlowReport,
  type FlowKind,
  type FlowMatchResult,
  type ViewportName,
} from "../../../scripts/online-flow/core";
import { runFlowMatch } from "../../../scripts/online-flow/driver";
import { startOnlineFixture, type OnlineFixture } from "./fixture";

let fixture: OnlineFixture;

test.beforeAll(async () => {
  fixture = await startOnlineFixture();
});

test.afterAll(async () => {
  await fixture?.stop();
});

const SEED = 7;
const MAX_ACTIONS = 6;
const ACTION_TIMEOUT_MS = 8_000;
const STALL_TIMEOUT_MS = 15_000;
const BASE_URL = (process.env.E2E_BASE_URL ?? "http://localhost:3100").replace(/\/+$/, "");

interface MatchSpec {
  readonly flow: FlowKind;
  readonly p1: ViewportName;
  readonly p2: ViewportName;
  readonly spectator: boolean;
}

async function runAndVerify(
  browser: Browser,
  testInfo: TestInfo,
  spec: MatchSpec,
): Promise<FlowMatchResult> {
  const started = Date.now();
  const startedAt = new Date(started).toISOString();
  const artifactDir = testInfo.outputPath(`online-flow-${spec.flow}`);
  const result = await runFlowMatch(browser, {
    flow: spec.flow,
    run: 1,
    baseUrl: BASE_URL,
    wsUrl: fixture.wsUrl,
    seed: SEED,
    p1: spec.p1,
    p2: spec.p2,
    spectator: spec.spectator,
    maxActions: MAX_ACTIONS,
    actionTimeoutMs: ACTION_TIMEOUT_MS,
    stallTimeoutMs: STALL_TIMEOUT_MS,
    mode: "greedy",
    artifactDir,
    serverLogs: () => fixture.logs(),
  });
  const report = buildFlowReport(
    [result],
    {
      baseUrl: BASE_URL,
      wsUrl: fixture.wsUrl,
      seed: SEED,
      maxActions: MAX_ACTIONS,
      actionTimeoutMs: ACTION_TIMEOUT_MS,
      stallTimeoutMs: STALL_TIMEOUT_MS,
      spectator: spec.spectator,
      fixturePort: fixture.port,
      startedAt,
    },
    Date.now() - started,
  );
  const reportPath = path.join(artifactDir, "report.json");
  fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
  const summary = formatFlowReport(report);
  fs.writeFileSync(path.join(artifactDir, "summary.txt"), `${summary}\n`);
  await testInfo.attach(`${spec.flow}-flow-summary`, {
    body: Buffer.from(`${summary}\nlog: ${result.artifacts.log}\nreport: ${reportPath}\n`),
    contentType: "text/plain",
  });
  for (const screenshot of [
    ...result.artifacts.screenshots,
    ...result.artifacts.finalScreenshots,
  ]) {
    if (!fs.existsSync(screenshot)) continue;
    await testInfo.attach(path.basename(screenshot), {
      path: screenshot,
      contentType: "image/png",
    });
  }
  expect(
    result.hang,
    `${summary}\nlog: ${result.artifacts.log}\nartifacts: ${artifactDir}`,
  ).toBeNull();
  expect(result.status, summary).toBe("completed");
  expect(result.actions, "the harness must play real actions before ending").toBeGreaterThan(0);
  expect(result.roles).toEqual({
    p1: spec.p1,
    p2: spec.p2,
    spectator: spec.spectator,
  });
  return result;
}

test("quick match desktop vs mobile completes through the real UI with progress/latency checks", async ({
  browser,
}, testInfo) => {
  test.setTimeout(120_000);
  const result = await runAndVerify(browser, testInfo, {
    flow: "quick",
    p1: "desktop",
    p2: "mobile",
    spectator: false,
  });
  expect(result.latencies.count).toBeGreaterThan(0);
  expect(result.latencies.p50).toBeGreaterThanOrEqual(0);
});

test("room by code mobile vs desktop plus spectator completes through the real UI", async ({
  browser,
}, testInfo) => {
  test.setTimeout(120_000);
  const result = await runAndVerify(browser, testInfo, {
    flow: "code",
    p1: "mobile",
    p2: "desktop",
    spectator: true,
  });
  expect(result.setupSteps).toBeGreaterThan(0);
  expect(result.latencies.count).toBeGreaterThan(0);
});
