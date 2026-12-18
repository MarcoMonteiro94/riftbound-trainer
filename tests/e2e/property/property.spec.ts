import fs from "node:fs";
import path from "node:path";
import { test, type Browser, type TestInfo } from "@playwright/test";
import { createRng, matchKnown, shrink, type PlayMode } from "../../../scripts/play/property";
import {
  newPlayContext,
  playRun,
  runOnce,
  VIEWPORTS,
  type RunConfig,
  type RunResult,
  type ViewportSpec,
} from "../../../scripts/play/property-run";
import { KNOWN } from "./known";

/**
 * #782: teste de propriedade da UI do board. Joga partidas de verdade em /practice (deck e seed
 * fixos, sem estado injetado), com um jogador aleatório e um "guloso" contra o bot, nos quatro
 * viewports, e confere as invariantes da mesa a cada passo (scripts/play/invariants.ts).
 *
 * Roda só com E2E_PROPERTY=1 (`pnpm test:e2e:property`). A semente das escolhas vem de
 * PROP_SEED (padrão: sorteada e impressa); uma falha imprime a seed, encolhe a sequência de ações
 * e guarda seed + ações + screenshot + trace em test-results/property/.
 *   PROP_STEPS            ações por partida (padrão 60)
 *   PROP_RUNS             partidas por viewport e deck (padrão 1)
 *   PROP_SHRINK_BUDGET    reproduções do encolhimento (padrão 10)
 *   PROP_DECKS            decks, separados por vírgula (padrão azir,baron)
 */
const BASE_SEED = Number(process.env.PROP_SEED ?? Math.floor(Math.random() * 1_000_000));
const STEPS = Number(process.env.PROP_STEPS ?? 60);
const RUNS = Number(process.env.PROP_RUNS ?? 1);
const SHRINK_BUDGET = Number(process.env.PROP_SHRINK_BUDGET ?? 10);
const DECKS = (process.env.PROP_DECKS ?? "azir,baron").split(",");
const OUT = path.join(process.cwd(), "test-results", "property");

function configsFor(viewport: ViewportSpec): RunConfig[] {
  const rng = createRng(BASE_SEED ^ (viewport.width * 31 + viewport.height));
  const configs: RunConfig[] = [];
  const modes: PlayMode[] = ["random", "greedy"];
  for (const [d, deck] of DECKS.entries()) {
    for (let run = 0; run < RUNS; run++) {
      configs.push({
        deck,
        seed: 1 + Math.floor(rng() * 9_999),
        playSeed: Math.floor(rng() * 1_000_000),
        viewport,
        mode: modes[(d + run) % modes.length]!,
        steps: STEPS,
      });
    }
  }
  return configs;
}

function slug(config: RunConfig): string {
  return `${config.viewport.name}-${config.deck}-seed${config.seed}-${config.mode}`;
}

/** Reproduz a sequência encolhida com trace e screenshot e grava tudo da falha. */
async function saveFailure(
  browser: Browser,
  config: RunConfig,
  original: RunResult,
  minimal: readonly string[],
  testInfo: TestInfo,
): Promise<RunResult> {
  const dir = path.join(OUT, slug(config));
  fs.mkdirSync(dir, { recursive: true });
  const context = await newPlayContext(browser, config.viewport);
  await context.tracing.start({ screenshots: true, snapshots: true });
  const page = await context.newPage();
  const replay = await playRun(page, config, minimal);
  await page.screenshot({ path: path.join(dir, "failure.png") });
  await context.tracing.stop({ path: path.join(dir, "trace.zip") });
  await context.close();
  const report = {
    violation: replay.violation ?? original.violation,
    reproducedOnMinimal: replay.violation !== null,
    config: { ...config, viewport: config.viewport.name },
    originalActions: original.actions,
    minimalActions: replay.actions,
    step: original.step,
    howToReplay: `PROP_SEED=${BASE_SEED} E2E_PROPERTY=1 pnpm test:e2e:property`,
  };
  fs.writeFileSync(path.join(dir, "failure.json"), JSON.stringify(report, null, 2));
  for (const file of ["failure.json", "failure.png", "trace.zip"]) {
    await testInfo.attach(`${slug(config)}/${file}`, { path: path.join(dir, file) });
  }
  return replay;
}

test.describe("board invariants in random matches (#782)", () => {
  test.beforeAll(() => {
    console.log(`property suite: PROP_SEED=${BASE_SEED} steps=${STEPS} runs=${RUNS}`);
  });

  for (const viewport of VIEWPORTS) {
    test(`${viewport.name}: invariants hold`, async ({ browser }, testInfo) => {
      test.setTimeout(30 * 60_000);
      const failures: string[] = [];
      for (const config of configsFor(viewport)) {
        const result = await runOnce(browser, config);
        testInfo.annotations.push({
          type: "run",
          description: `${slug(config)}: ${result.actions.length} actions${result.finished ? ", match finished" : ""}${result.violation ? `, VIOLATION ${result.violation.kind}` : ""}`,
        });
        if (result.violation === null) continue;
        const known = matchKnown(result.violation, KNOWN);
        if (known) {
          testInfo.annotations.push({
            type: "known violation",
            description: `#${known.issue} ${result.violation.kind}: ${result.violation.detail} (${slug(config)})`,
          });
          continue;
        }
        const kind = result.violation.kind;
        // Mesma classe de violação na sequência encolhida (outra seria outro bug).
        const minimal = await shrink(
          result.actions,
          async (candidate) => {
            const again = await runOnce(browser, config, candidate);
            return again.violation?.kind === kind;
          },
          SHRINK_BUDGET,
        );
        const replay = await saveFailure(browser, config, result, minimal, testInfo);
        failures.push(
          `${slug(config)} PROP_SEED=${BASE_SEED}: ${result.violation.kind}: ${result.violation.detail}\n` +
            `  original ${result.actions.length} actions, minimal ${replay.actions.length}: ${replay.actions.join(" > ")}`,
        );
      }
      if (failures.length > 0) throw new Error(`Invariant violations:\n${failures.join("\n")}`);
    });
  }
});
