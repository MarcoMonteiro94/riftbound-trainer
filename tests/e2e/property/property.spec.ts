import path from "node:path";
import { test, type TestInfo } from "@playwright/test";
import { createRng, matchKnown, shrink, type PlayMode } from "../../../scripts/play/property";
import {
  failureReport,
  failureSlug,
  minimalVerification,
  violationLogLine,
  writeFailure,
  type Verification,
} from "../../../scripts/play/property-failure";
import {
  runOnce,
  selectViewports,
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
 * PROP_SEED (padrão: sorteada e impressa); uma falha imprime seed + ações + detalhe e grava isso
 * em test-results/property/ ANTES de encolher; depois encolhe com limite de chamadas e de tempo
 * por violação e guarda só failure.json + failure.png na pasta da falha (sem trace).
 *   PROP_STEPS         ações por partida (padrão 60)
 *   PROP_RUNS          partidas por viewport e deck (padrão 1)
 *   PROP_SHRINK_BUDGET reproduções máx. do encolhimento por violação (padrão 10)
 *   PROP_SHRINK_TIME   limite em ms do encolhimento por violação (padrão 60000)
 *   PROP_VERIFY_TIME   limite próprio do replay de verificação do mínimo (padrão 60000)
 *   PROP_VIEWPORTS     telas, separadas por vírgula (padrão: as quatro)
 *   PROP_DECKS         decks, separados por vírgula (padrão azir,baron)
 */
const BASE_SEED = Number(process.env.PROP_SEED ?? Math.floor(Math.random() * 1_000_000));
const STEPS = Number(process.env.PROP_STEPS ?? 60);
const RUNS = Number(process.env.PROP_RUNS ?? 1);
const SHRINK_BUDGET = Number(process.env.PROP_SHRINK_BUDGET ?? 10);
const SHRINK_TIME_MS = Number(process.env.PROP_SHRINK_TIME ?? 60_000);
const VERIFY_TIME_MS = Number(process.env.PROP_VERIFY_TIME ?? 60_000);
const RUN_VIEWPORTS = selectViewports(process.env.PROP_VIEWPORTS);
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

/** Grava a pasta da falha e anexa os arquivos (failure.json + failure.png) ao relatório. */
async function saveFailure(
  config: RunConfig,
  result: RunResult,
  minimal: readonly string[],
  verification: Verification,
  testInfo: TestInfo,
): Promise<void> {
  const report = failureReport(BASE_SEED, config, result, minimal, verification);
  const artifact = writeFailure(OUT, config, report, result.screenshot);
  for (const file of artifact.files) {
    await testInfo.attach(`${failureSlug(config)}/${file}`, {
      path: path.join(artifact.dir, file),
    });
  }
}

test.describe("board invariants in random matches (#782)", () => {
  for (const viewport of RUN_VIEWPORTS) {
    for (const [index, config] of configsFor(viewport).entries()) {
      const slug = failureSlug(config);
      // O título não pode carregar o seed sorteado: o Playwright coleta títulos e roda o worker
      // em processos diferentes, e no nightly (sem PROP_SEED) os dois sorteiam seeds distintos.
      const title = `${viewport.name} ${config.deck} #${index + 1} ${config.mode}`;
      test(`${title}: invariants hold`, async ({ browser }, testInfo) => {
        test.setTimeout(30 * 60_000);
        const started = Date.now();
        testInfo.annotations.push({
          type: "seed",
          description: `PROP_SEED=${BASE_SEED} viewport=${viewport.name} steps=${STEPS} runs=${RUNS} shrinkTimeMs=${SHRINK_TIME_MS} verifyTimeMs=${VERIFY_TIME_MS}`,
        });
        console.log(
          `property suite: viewport=${viewport.name} PROP_SEED=${BASE_SEED} steps=${STEPS} runs=${RUNS} shrinkTimeMs=${SHRINK_TIME_MS} verifyTimeMs=${VERIFY_TIME_MS}`,
        );
        try {
          let result: RunResult;
          try {
            result = await runOnce(browser, config, undefined, { screenshot: true });
          } catch (error) {
            throw new Error(
              `${slug} PROP_SEED=${BASE_SEED}: harness error: ${(error as Error).message}`,
            );
          }
          testInfo.annotations.push({
            type: "run",
            description: `${slug}: ${result.actions.length} actions${result.finished ? ", match finished" : ""}${result.violation ? `, VIOLATION ${result.violation.kind}` : ""}`,
          });
          if (result.violation === null) return;
          const known = matchKnown(result.violation, KNOWN);
          if (known) {
            testInfo.annotations.push({
              type: "known violation",
              description: `#${known.issue} ${result.violation.kind}: ${result.violation.detail} (${slug})`,
            });
            return;
          }
          // #1292: grava e imprime a violação original ANTES de encolher (seed, ações, detalhe);
          // se o shrink estourar o tempo ou o runner morrer, a falha já está no artefato.
          writeFailure(
            OUT,
            config,
            failureReport(BASE_SEED, config, result, result.actions),
            result.screenshot,
          );
          console.log(violationLogLine(BASE_SEED, config, result));
          const kind = result.violation.kind;
          const violationDeadline = Date.now() + SHRINK_TIME_MS;
          let minimal = result.actions;
          try {
            // Mesma classe de violação na sequência encolhida (outra seria outro bug).
            // O limite de tempo por violação vale para o shrink inteiro (o replay recebe o
            // deadline e para ao estourar, devolvendo a última sequência que falha).
            minimal = await shrink(
              result.actions,
              async (candidate, deadline) => {
                const again = await runOnce(browser, config, candidate, { deadline });
                return again.violation?.kind === kind;
              },
              {
                budget: SHRINK_BUDGET,
                timeMs: Math.max(0, violationDeadline - Date.now()),
              },
            );
          } catch (error) {
            testInfo.annotations.push({
              type: "shrink-error",
              description: (error as Error).message.slice(0, 300),
            });
          }
          // O replay do mínimo tem prazo próprio, fora do PROP_SHRINK_TIME; se ele estourar,
          // o resultado é "unverified" (não "não reproduzido").
          let verify: RunResult | null = null;
          try {
            verify = await runOnce(browser, config, minimal, {
              deadline: Date.now() + VERIFY_TIME_MS,
            });
          } catch (error) {
            testInfo.annotations.push({
              type: "replay-error",
              description: (error as Error).message.slice(0, 300),
            });
          }
          const verification = minimalVerification(result, verify);
          await saveFailure(config, result, minimal, verification, testInfo);
          console.log(
            `[property] shrunk ${slug} original=${result.actions.length} minimal=${minimal.length} verification=${verification} actions=${JSON.stringify(minimal)}`,
          );
          throw new Error(
            `Invariant violation: ${slug} PROP_SEED=${BASE_SEED}: ${result.violation.kind}: ${result.violation.detail}
` +
              `  original ${result.actions.length} actions, minimal ${minimal.length}, verification=${verification}: ${minimal.join(" > ")}`,
          );
        } finally {
          console.log(`[property] ${slug} took ${Math.round((Date.now() - started) / 1000)}s`);
        }
      });
    }
  }
});
