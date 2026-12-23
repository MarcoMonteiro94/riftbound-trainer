/**
 * Seleção de specs do job red-first (#778/#1358/#1395).
 *
 * Recebe no stdin a lista de arquivos alterados (um por linha) e imprime, separados por
 * espaço, os specs de `tests/e2e/real-play` adicionados ou modificados. O nome do spec
 * decide o projeto: `<nome>.desktop.spec.ts` roda só no desktop (regra em
 * playwright.config.ts) e entra na lista como qualquer outro spec.
 */
const REAL_PLAY_SPEC = /^tests\/e2e\/real-play\/.+\.spec\.ts$/;

export function redFirstSpecs(files: readonly string[]): string[] {
  return files
    .map((file) => file.trim().replace(/\\/g, "/"))
    .filter((file) => REAL_PLAY_SPEC.test(file));
}

async function main(): Promise<void> {
  let input = "";
  for await (const chunk of process.stdin) input += String(chunk);
  process.stdout.write(`${redFirstSpecs(input.split(/\r?\n/)).join(" ")}\n`);
}

if (process.argv[1]?.endsWith("red-first-specs.ts") === true) {
  main().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
