import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi, afterEach } from "vitest";
import { parseTomlSubset, validateDeployTargets } from "../../../scripts/deploy/validate-target";

const ROOT = path.resolve(__dirname, "../../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

describe("Fly.io deploy target (issue #1001)", () => {
  const flyToml = read("fly.toml");
  const parsed = parseTomlSubset(flyToml);

  it("uses the hardened Dockerfile.online with one small machine in iad", () => {
    expect(parsed.values[""]?.app).toBe("riftbound-ws");
    expect(parsed.values[""]?.primary_region).toBe("iad");
    expect(parsed.values.build?.dockerfile).toBe("Dockerfile.online");
    const vm = parsed.values.vm ?? parsed.arrays.vm?.[0];
    expect(vm?.size).toBe("shared-cpu-1x");
    expect(vm?.memory).toMatch(/^(256|384|512)mb$/);
  });

  it("keeps WebSockets and timers alive behind Fly's HTTPS proxy", () => {
    const service = parsed.values.http_service;
    expect(service).toMatchObject({
      internal_port: "3011",
      force_https: "true",
      min_machines_running: "1",
      auto_start_machines: "true",
    });
    expect(["off", "false"].some((value) => service?.auto_stop_machines === value)).toBe(true);
    const checks = parsed.arrays["http_service.checks"] ?? [];
    expect(checks.some((check) => ["/health", "/readyz"].includes(check.path ?? ""))).toBe(true);
  });

  it("configures the public origin, proxy IP header and hardening limits", () => {
    expect(parsed.values.env).toMatchObject({
      ONLINE_STORE: "postgres",
      ONLINE_HOST: "0.0.0.0",
      ONLINE_PORT: "3011",
      ALLOWED_ORIGINS: "https://riftbound.prizecard.app",
      ONLINE_TRUST_PROXY: "1",
      ONLINE_CLIENT_IP_HEADER: "fly-client-ip",
      MAX_CONNECTIONS: "500",
      MAX_CONNECTIONS_PER_IP: "50",
      MAX_ROOMS_PER_IP: "20",
      ONLINE_RATE_LIMIT_MAX: "60",
      ONLINE_RATE_LIMIT_WINDOW_MS: "1000",
      ONLINE_ACTION_RATE_LIMIT_MAX: "60",
      ONLINE_ACTION_RATE_LIMIT_WINDOW_MS: "10000",
      ONLINE_HANDSHAKE_TIMEOUT_MS: "10000",
      ONLINE_HEARTBEAT_INTERVAL_MS: "30000",
      ONLINE_SHUTDOWN_TIMEOUT_MS: "10000",
    });
  });

  it("never commits DATABASE_URL or credentials in fly.toml", () => {
    expect(parsed.values.env).not.toHaveProperty("DATABASE_URL");
    expect(flyToml).not.toMatch(/postgres(?:ql)?:\/\/[^\s"']+@/);
    expect(flyToml).toContain("aws-1-sa-east-1.pooler.supabase.com");
    expect(flyToml).toContain("6543");
    expect(flyToml).toContain("prepare:false");
    expect(flyToml).not.toContain("aws-0-");
  });

  it("passes the validate:deploy script on the repository files", () => {
    expect(validateDeployTargets({ root: ROOT })).toEqual([]);
  });

  it("reports a missing secret URL or insecure proxy setting", () => {
    const issues = validateDeployTargets({
      root: ROOT,
      overrides: {
        "fly.toml": flyToml
          .replace(
            'ONLINE_CLIENT_IP_HEADER = "fly-client-ip"',
            'ONLINE_CLIENT_IP_HEADER = "x-forwarded-for"',
          )
          .replace("force_https = true", "force_https = false")
          .replace("[env]", '[env]\n  DATABASE_URL = "postgresql://user:pass@host:5432/db"'),
      },
    });
    expect(issues.join("\n")).toContain("ONLINE_CLIENT_IP_HEADER");
    expect(issues.join("\n")).toContain("force_https");
    expect(issues.join("\n")).toContain("DATABASE_URL");
  });
});

describe("environment and deploy docs contract (issue #1001)", () => {
  it("documents the pooler/direct URLs and Fly proxy header in .env.example", () => {
    const envExample = read(".env.example");
    expect(envExample).toContain("DIRECT_DATABASE_URL=");
    expect(envExample).toContain("ONLINE_CLIENT_IP_HEADER=");
    expect(envExample).toContain("sslmode=require");
    expect(envExample).toContain("aws-1-sa-east-1.pooler.supabase.com:6543");
    expect(envExample).toContain("aws-1-sa-east-1.pooler.supabase.com:5432");
    expect(envExample).toContain("DATABASE_URL_POOLER");
    expect(envExample).toContain("DATABASE_URL_SESSION");
    expect(envExample).not.toContain("aws-0-");
  });

  it("keeps Vercel + Fly + Supabase as the main runbook path and VPS as fallback", () => {
    const deploy = read("docs/DEPLOY.md");
    for (const required of [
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
    ]) {
      expect(deploy, `docs/DEPLOY.md mentions ${required}`).toContain(required);
    }
    expect(deploy.indexOf("Vercel")).toBeLessThan(deploy.indexOf("Docker Compose"));
    expect(deploy).not.toContain("aws-0-");
    expect(deploy).toContain("riftbound-ws.fly.dev");
    expect(deploy).not.toContain("riftbound-online");
    expect(deploy).toContain("deploy real em `iad`");
  });
});

describe("next.config.ts on Vercel", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  async function loadConfig(env: Record<string, string>) {
    vi.resetModules();
    for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
    const mod = await import("../../../next.config");
    return mod.default;
  }

  it("does not enable standalone output on Vercel (only the Docker build opts in)", async () => {
    const vercel = await loadConfig({ VERCEL: "1", NEXT_STANDALONE: "" });
    expect(vercel.output).toBeUndefined();
    const docker = await loadConfig({ NEXT_STANDALONE: "1" });
    expect(docker.output).toBe("standalone");
  });
});
