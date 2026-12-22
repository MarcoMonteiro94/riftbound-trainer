/**
 * Artefato e log de uma falha do property suite (#782/#1292): a violação original é gravada e
 * impressa antes de encolher, e a pasta da falha guarda só o JSON (seed, config e ações) e o PNG
 * do momento da violação — o bastante para reproduzir, sem traces gigantes.
 */
import fs from "node:fs";
import path from "node:path";
import type { Violation } from "./property";
import type { RunConfig, RunResult } from "./property-run";

export interface FailureReport {
  readonly violation: Violation | null;
  readonly reproducedOnMinimal: boolean;
  readonly config: {
    readonly deck: string;
    readonly seed: number;
    readonly playSeed: number;
    readonly viewport: string;
    readonly mode: string;
    readonly steps: number;
  };
  readonly originalActions: readonly string[];
  readonly minimalActions: readonly string[];
  readonly step: number;
  readonly howToReplay: string;
}

export interface FailureArtifact {
  readonly dir: string;
  readonly files: readonly string[];
}

export function failureSlug(config: RunConfig): string {
  return `${config.viewport.name}-${config.deck}-seed${config.seed}-${config.mode}`;
}

/** Linha única (JSON-friendly) com seed, config, detalhe e ações originais, impressa antes do shrink. */
export function violationLogLine(baseSeed: number, config: RunConfig, result: RunResult): string {
  const violation = result.violation;
  return (
    `[property] violation ${failureSlug(config)} PROP_SEED=${baseSeed} ` +
    `deck=${config.deck} seed=${config.seed} playSeed=${config.playSeed} ` +
    `mode=${config.mode} steps=${config.steps} ` +
    `kind=${violation?.kind ?? "none"} detail=${JSON.stringify(violation?.detail ?? "")} ` +
    `actions=${JSON.stringify(result.actions)}`
  );
}

export function failureReport(
  baseSeed: number,
  config: RunConfig,
  original: RunResult,
  minimal: readonly string[],
  reproducedOnMinimal = false,
): FailureReport {
  return {
    violation: original.violation,
    reproducedOnMinimal,
    config: {
      deck: config.deck,
      seed: config.seed,
      playSeed: config.playSeed,
      viewport: config.viewport.name,
      mode: config.mode,
      steps: config.steps,
    },
    originalActions: original.actions,
    minimalActions: minimal,
    step: original.step,
    howToReplay: `PROP_SEED=${baseSeed} E2E_PROPERTY=1 pnpm test:e2e:property`,
  };
}

/** Grava a pasta da falha só com failure.json e (quando há) failure.png. */
export function writeFailure(
  outDir: string,
  config: RunConfig,
  report: FailureReport,
  screenshot?: Buffer,
): FailureArtifact {
  const dir = path.join(outDir, failureSlug(config));
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const files = ["failure.json"];
  fs.writeFileSync(path.join(dir, "failure.json"), JSON.stringify(report, null, 2));
  if (screenshot !== undefined) {
    fs.writeFileSync(path.join(dir, "failure.png"), screenshot);
    files.push("failure.png");
  }
  return { dir, files };
}
