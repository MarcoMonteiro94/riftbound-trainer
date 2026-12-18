/**
 * Trava de #778: E2E de bug de carta/regra jogam pela UI (driver), nunca com estado injetado.
 * Varre `tests/e2e/real-play/**` e `scripts/play/**` atrás de /dev/table, `?scenario=`, fixtures de
 * mesa e estado gravado em storage; e exige que cada spec de real-play use o driver.
 * Uso: `pnpm check:real-play` (CI, job lint). Sai com 1 e lista arquivo:linha por violação.
 */
import fs from "node:fs";
import path from "node:path";

export interface Violation {
  readonly file: string;
  readonly line: number;
  readonly rule: string;
  readonly text: string;
}

const FORBIDDEN: readonly { rule: string; pattern: RegExp }[] = [
  { rule: "no /dev/table", pattern: /\/dev\/table/ },
  { rule: "no ?scenario= fixtures", pattern: /[?&]scenario=/ },
  { rule: "no table fixtures", pattern: /sim\/client\/scenarios|tableFixture|TABLE_FIXTURES/ },
  { rule: "no injected game state", pattern: /riftbound\.(?:match|game|state|session)/i },
];

/** Linhas de comentário são ignoradas: o texto proibido pode ser citado para explicar a regra. */
function isComment(line: string): boolean {
  const t = line.trim();
  return t.startsWith("//") || t.startsWith("*") || t.startsWith("/*");
}

export function scanSource(file: string, source: string): Violation[] {
  const out: Violation[] = [];
  source.split("\n").forEach((text, i) => {
    if (isComment(text)) return;
    for (const { rule, pattern } of FORBIDDEN) {
      if (pattern.test(text)) out.push({ file, line: i + 1, rule, text: text.trim() });
    }
  });
  if (/\.spec\.ts$/.test(file) && !/scripts\/play\/driver/.test(source)) {
    out.push({
      file,
      line: 1,
      rule: "real-play spec must use the scripts/play driver",
      text: "missing import from scripts/play/driver",
    });
  }
  return out;
}

function walk(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return walk(full);
    return /\.(ts|tsx)$/.test(entry.name) ? [full] : [];
  });
}

export function scanRepo(root: string): Violation[] {
  const files = [
    ...walk(path.join(root, "tests", "e2e", "real-play")),
    ...walk(path.join(root, "scripts", "play")).filter(
      (f) => !f.endsWith("check-no-injected-state.ts"),
    ),
  ];
  return files.flatMap((f) => scanSource(path.relative(root, f), fs.readFileSync(f, "utf8")));
}

if (process.argv[1] !== undefined && /check-no-injected-state\.ts$/.test(process.argv[1])) {
  const violations = scanRepo(process.cwd());
  for (const v of violations) console.error(`${v.file}:${v.line}  ${v.rule}  -> ${v.text}`);
  if (violations.length > 0) {
    console.error(
      `\n${violations.length} violation(s): real-play E2Es must play through the driver.`,
    );
    process.exit(1);
  }
  console.log("real-play: no injected state, every spec uses the driver");
}
