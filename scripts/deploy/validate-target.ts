/**
 * Validação local dos artefatos do deploy principal (#1001): `fly.toml`
 * (Fly.io só WS), `.env.example`, `docs/DEPLOY.md` e `next.config.ts`
 * (standalone só no Docker, nunca no Vercel). Não abre conexão nem exige
 * segredos; roda com `pnpm deploy:validate` e nos testes unitários.
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export interface TomlSubset {
  readonly values: Record<string, Record<string, string>>;
  readonly arrays: Record<string, Record<string, string>[]>;
}

function stripComment(rawLine: string): string {
  let inString = false;
  let quote = "";
  for (let index = 0; index < rawLine.length; index += 1) {
    const char = rawLine[index]!;
    if (inString) {
      if (char === quote && rawLine[index - 1] !== "\\") inString = false;
      continue;
    }
    if (char === '"' || char === "'") {
      inString = true;
      quote = char;
      continue;
    }
    if (char === "#") return rawLine.slice(0, index);
  }
  return rawLine;
}

function parseScalar(raw: string): string {
  const value = raw.trim();
  if (value.startsWith('"') && value.endsWith('"')) {
    try {
      return JSON.parse(value) as string;
    } catch {
      return value.slice(1, -1);
    }
  }
  if (value.startsWith("'") && value.endsWith("'")) return value.slice(1, -1);
  return value;
}

/** Small TOML reader for the scalar tables and array-of-tables used in fly.toml. */
export function parseTomlSubset(content: string): TomlSubset {
  const values: Record<string, Record<string, string>> = {};
  const arrays: Record<string, Record<string, string>[]> = {};
  let currentSection = "";
  let currentArray: Record<string, string> | null = null;
  const table = (section: string): Record<string, string> => {
    values[section] ??= {};
    return values[section]!;
  };
  for (const rawLine of content.split(/\r?\n/)) {
    const line = stripComment(rawLine).trim();
    if (line === "") continue;
    const arrayHeader = line.match(/^\[\[(.+)\]\]$/);
    if (arrayHeader) {
      currentSection = arrayHeader[1]!.trim();
      currentArray = {};
      (arrays[currentSection] ??= []).push(currentArray);
      continue;
    }
    const header = line.match(/^\[(.+)\]$/);
    if (header) {
      currentSection = header[1]!.trim();
      currentArray = null;
      table(currentSection);
      continue;
    }
    const entry = line.match(/^([A-Za-z0-9_.-]+)\s*=\s*(.+)$/);
    if (!entry) continue;
    const target = currentArray ?? table(currentSection);
    target[entry[1]!] = parseScalar(entry[2]!);
  }
  return { values, arrays };
}

const REQUIRED_FLY_ENV: Readonly<Record<string, string>> = {
  ONLINE_STORE: "postgres",
  ONLINE_HOST: "0.0.0.0",
  ONLINE_PORT: "3011",
  ALLOWED_ORIGINS: "https://riftbound.prizecard.app",
  ONLINE_TRUST_PROXY: "1",
  ONLINE_CLIENT_IP_HEADER: "fly-client-ip",
};

const REQUIRED_FLY_ENV_KEYS = [
  "ONLINE_STORE",
  "ONLINE_HOST",
  "ONLINE_PORT",
  "ALLOWED_ORIGINS",
  "ONLINE_TRUST_PROXY",
  "ONLINE_CLIENT_IP_HEADER",
  "MAX_CONNECTIONS",
  "MAX_CONNECTIONS_PER_IP",
  "MAX_ROOMS_PER_IP",
  "ONLINE_RATE_LIMIT_MAX",
  "ONLINE_RATE_LIMIT_WINDOW_MS",
  "ONLINE_ACTION_RATE_LIMIT_MAX",
  "ONLINE_ACTION_RATE_LIMIT_WINDOW_MS",
  "ONLINE_HANDSHAKE_TIMEOUT_MS",
  "ONLINE_HEARTBEAT_INTERVAL_MS",
  "ONLINE_HTTP_KEEP_ALIVE_TIMEOUT_MS",
  "ONLINE_HTTP_HEADERS_TIMEOUT_MS",
  "ONLINE_HTTP_REQUEST_TIMEOUT_MS",
  "ONLINE_SHUTDOWN_TIMEOUT_MS",
  "ONLINE_ACTION_TIMEOUT_MS",
  "ONLINE_DISCONNECT_GRACE_MS",
] as const;

const REQUIRED_DEPLOY_DOC = [
  "Vercel",
  "Fly.io",
  "Supabase",
  "prj_NGZBwP0assGcVRzduAWSDu2OKjMW",
  "riftbound.prizecard.app",
  "ws.riftbound.prizecard.app",
  "NEXT_PUBLIC_ONLINE_WS_URL=wss://ws.riftbound.prizecard.app/ws",
  "DIRECT_DATABASE_URL",
  "DATABASE_URL_POOLER",
  "DATABASE_URL_SESSION",
  "~/.config/riftbound/supabase.env",
  "aws-1-sa-east-1.pooler.supabase.com:6543",
  "aws-1-sa-east-1.pooler.supabase.com:5432",
  "pnpm db:migrate",
  "pnpm online:flow",
  "fly certs add ws.riftbound.prizecard.app",
  "Docker Compose",
] as const;

const REQUIRED_ENV_EXAMPLE = [
  "DIRECT_DATABASE_URL=",
  "ONLINE_CLIENT_IP_HEADER=",
  "sslmode=require",
  "DATABASE_URL_POOLER",
  "DATABASE_URL_SESSION",
  "aws-1-sa-east-1.pooler.supabase.com:6543",
  "aws-1-sa-east-1.pooler.supabase.com:5432",
] as const;

function validateFlyToml(content: string): string[] {
  const issues: string[] = [];
  const { values, arrays } = parseTomlSubset(content);
  const root = values[""] ?? {};
  const build = values.build ?? {};
  const service = values.http_service ?? {};
  const env = values.env ?? {};
  const vm = values.vm ?? arrays.vm?.[0] ?? {};
  const checks = arrays["http_service.checks"] ?? [];

  if (root.app !== "riftbound-ws") issues.push("fly.toml: app must be riftbound-ws");
  if (root.primary_region !== "iad") issues.push("fly.toml: primary_region must be iad");
  if (build.dockerfile !== "Dockerfile.online")
    issues.push("fly.toml: [build] dockerfile must be Dockerfile.online");
  if (service.internal_port !== "3011")
    issues.push("fly.toml: http_service.internal_port must be 3011");
  if (service.force_https !== "true")
    issues.push("fly.toml: http_service.force_https must be true");
  if (service.auto_stop_machines !== "stop")
    issues.push('fly.toml: http_service.auto_stop_machines must be "stop" (stop when idle)');
  if (service.auto_start_machines !== "true")
    issues.push("fly.toml: http_service.auto_start_machines must be true to wake on traffic");
  if (service.min_machines_running !== "0")
    issues.push("fly.toml: http_service.min_machines_running must be 0");
  if (!checks.some((check) => ["/health", "/readyz"].includes(check.path ?? "")))
    issues.push("fly.toml: add an http_service.checks entry on /health or /readyz");
  if (vm.size !== "shared-cpu-1x") issues.push("fly.toml: vm.size must be shared-cpu-1x");
  if (!/^(256|384|512)mb$/.test(vm.memory ?? ""))
    issues.push("fly.toml: vm.memory must be 256mb, 384mb or 512mb");

  for (const key of REQUIRED_FLY_ENV_KEYS)
    if (env[key] === undefined || env[key] === "")
      issues.push(`fly.toml: [env] ${key} is required`);
  for (const [key, expected] of Object.entries(REQUIRED_FLY_ENV)) {
    if (env[key] !== expected)
      issues.push(`fly.toml: [env] ${key} must be "${expected}" (got "${env[key] ?? ""}")`);
  }
  if (content.includes("aws-0-")) issues.push("fly.toml: use the aws-1-sa-east-1 pooler host");
  if (env.DATABASE_URL !== undefined)
    issues.push("fly.toml: DATABASE_URL must be a Fly secret, not [env] DATABASE_URL");
  if (/postgres(?:ql)?:\/\/[^\s"'#]+@/.test(content))
    issues.push("fly.toml: embedded Postgres credentials are not allowed (use fly secrets)");
  return issues;
}

function validateEnvExample(content: string): string[] {
  const issues: string[] = [];
  for (const required of REQUIRED_ENV_EXAMPLE)
    if (!content.includes(required))
      issues.push(`.env.example: missing deploy contract reference ${required}`);
  if (content.includes("aws-0-")) issues.push(".env.example: use the aws-1-sa-east-1 pooler host");
  const credentials = [
    ...content.matchAll(/postgres(?:ql)?:\/\/[^\s"'#]+:([^\s"'@]+)@([^\s"'/:]+)/g),
  ];
  for (const match of credentials) {
    const password = match[1] ?? "";
    const host = match[2] ?? "";
    const placeholder = password.startsWith("<") || host.includes("<");
    const local = host === "127.0.0.1" || host === "localhost";
    if (!placeholder && !local)
      issues.push(".env.example: only local default credentials may appear");
  }
  return issues;
}

function validateDeployDocs(content: string): string[] {
  const issues: string[] = [];
  for (const required of REQUIRED_DEPLOY_DOC)
    if (!content.includes(required)) issues.push(`docs/DEPLOY.md: missing ${required}`);
  if (content.includes("aws-0-"))
    issues.push("docs/DEPLOY.md: use the aws-1-sa-east-1 pooler host");
  const vercel = content.indexOf("Vercel");
  const compose = content.indexOf("Docker Compose");
  if (vercel < 0 || compose < 0 || vercel > compose)
    issues.push("docs/DEPLOY.md: Vercel+Fly+Supabase must come before the Docker Compose fallback");
  return issues;
}

function validateNextConfig(content: string): string[] {
  const issues: string[] = [];
  if (!content.includes('NEXT_STANDALONE === "1"'))
    issues.push(
      "next.config.ts: standalone output must stay opt-in (NEXT_STANDALONE=1) for Vercel",
    );
  return issues;
}

export interface ValidateDeployOptions {
  readonly root?: string;
  /** Test hook: replaces a repo-relative file's contents. */
  readonly overrides?: Readonly<Record<string, string>>;
}

export function validateDeployTargets(options: ValidateDeployOptions = {}): string[] {
  const root = options.root ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
  const read = (file: string): string => {
    const override = options.overrides?.[file];
    if (override !== undefined) return override;
    return readFileSync(path.join(root, file), "utf8");
  };
  const issues = [
    ...validateFlyToml(read("fly.toml")),
    ...validateEnvExample(read(".env.example")),
    ...validateDeployDocs(read("docs/DEPLOY.md")),
    ...validateNextConfig(read("next.config.ts")),
  ];
  return issues;
}

function main(): void {
  const issues = validateDeployTargets();
  if (issues.length > 0) {
    for (const issue of issues) console.error(`deploy:validate: ${issue}`);
    process.exitCode = 1;
    return;
  }
  console.log("deploy:validate: fly.toml, .env.example, docs/DEPLOY.md and next.config.ts OK");
}

if (
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main();
}
