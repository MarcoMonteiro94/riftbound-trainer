/**
 * Classificação de mudanças para o CI (#1226).
 *
 * PR só de docs não roda os jobs de E2E (property, online, e2e, real-play, red-first).
 * O gate `checks` lê o stdout (true = roda E2E) a partir da lista de arquivos no stdin.
 * Testes unitários (docs e CODEMAP) continuam rodando nesses PRs.
 */
const DOCS_ONLY = /^(?:docs\/|.*\.md$)/;

export function isDocsOnly(files: readonly string[]): boolean {
  if (files.length === 0) return false;
  return files.every((file) => DOCS_ONLY.test(file.replace(/\\/g, "/")));
}

export function needsE2E(files: readonly string[]): boolean {
  return !isDocsOnly(files);
}

async function main(): Promise<void> {
  let input = "";
  for await (const chunk of process.stdin) input += String(chunk);
  const files = input
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  process.stdout.write(`${needsE2E(files)}\n`);
}

if (process.argv[1]?.endsWith("ci-changes.ts") === true) {
  main().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
