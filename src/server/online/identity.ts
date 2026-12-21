/**
 * Identidade do servidor online (F8, #1003/#1008): verifica o access token do
 * Supabase Auth no servidor e nunca confia em accountId vindo do cliente. O
 * token só é usado no header HTTP da verificação; nunca é logado nem devolvido.
 *
 * Para E2E hermético (sem rede/segredos reais), `ONLINE_TEST_AUTH_SECRET`
 * habilita tokens HMAC locais (`signTestAccountToken`). Esse caminho só existe
 * quando a variável está configurada no processo do servidor de teste; a
 * produção não configura o segredo e usa apenas o Supabase.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { isBetaAccount, type BetaEnv } from "@/lib/beta-access";
import { isValidAccountId } from "@/lib/sim/online";
import { MAX_AUTH_TOKEN_LENGTH } from "@/lib/sim/online";
import { displayNameFromMetadata } from "@/lib/auth/user-metadata";

export interface VerifiedAccount {
  readonly id: string;
  readonly email: string | null;
  /** Nome público da conta vindo do perfil de autenticação (metadata), quando houver. */
  readonly displayName?: string;
  /** Conta beta (#1209): allowlist/corte por `created_at`; não-beta não joga Ranked. */
  readonly beta: boolean;
}

export type AccessTokenVerifier = (token: string) => Promise<VerifiedAccount | null>;

type Env = Readonly<Record<string, string | undefined>>;

function trimmed(env: Env, name: string): string {
  const value = env[name]?.trim();
  return value === undefined || value === "" ? "" : value;
}

/** Hard bound for GoTrue token verification so a stalled auth call cannot hang a handshake. */
export const SUPABASE_AUTH_TIMEOUT_MS = 5000;

interface SupabasePublicConfig {
  readonly url: string;
  readonly anonKey: string;
}

function readSupabasePublicConfig(env: Env): SupabasePublicConfig | null {
  const url = trimmed(env, "NEXT_PUBLIC_SUPABASE_URL") || trimmed(env, "SUPABASE_URL");
  const anonKey =
    trimmed(env, "NEXT_PUBLIC_SUPABASE_ANON_KEY") ||
    trimmed(env, "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY") ||
    trimmed(env, "SUPABASE_ANON_KEY") ||
    trimmed(env, "SUPABASE_PUBLISHABLE_KEY");
  if (url === "" || anonKey === "") return null;
  return { url: url.replace(/\/+$/, ""), anonKey };
}

/** Verifies a Supabase Auth access token through GoTrue `/auth/v1/user`. */
export function createSupabaseTokenVerifier(
  config: SupabasePublicConfig,
  fetchImpl: typeof fetch = fetch,
  env: BetaEnv = process.env,
): AccessTokenVerifier {
  const endpoint = `${config.url.replace(/\/+$/, "")}/auth/v1/user`;
  return async (token: string) => {
    if (token === "" || token.length > MAX_AUTH_TOKEN_LENGTH) return null;
    try {
      const response = await fetchImpl(endpoint, {
        method: "GET",
        headers: {
          apikey: config.anonKey,
          Authorization: `Bearer ${token}`,
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(SUPABASE_AUTH_TIMEOUT_MS),
      });
      if (!response.ok) return null;
      const body = (await response.json()) as unknown;
      if (typeof body !== "object" || body === null) return null;
      const record = body as Record<string, unknown>;
      if (typeof record.id !== "string" || !isValidAccountId(record.id)) return null;
      const displayName = displayNameFromMetadata(record.user_metadata);
      const email = typeof record.email === "string" ? record.email : null;
      const createdAt = typeof record.created_at === "string" ? record.created_at : null;
      return {
        id: record.id,
        email,
        ...(displayName === null ? {} : { displayName }),
        beta: isBetaAccount({ email, createdAt }, env),
      };
    } catch {
      return null;
    }
  };
}

/** Signs a deterministic local test account token (E2E only; never a real credential). */
export function signTestAccountToken(secret: string, accountId: string): string {
  if (secret === "") throw new Error("A test auth secret is required");
  if (!isValidAccountId(accountId)) throw new Error("Invalid test account id");
  const encoded = Buffer.from(accountId, "utf8").toString("base64url");
  const signature = createHmac("sha256", secret).update(encoded).digest("hex");
  return `${encoded}.${signature}`;
}

/** Verifies tokens produced by `signTestAccountToken` (only when the secret is configured). */
export function createTestTokenVerifier(secret: string): AccessTokenVerifier {
  return async (token: string) => {
    if (token === "" || token.length > MAX_AUTH_TOKEN_LENGTH) return null;
    const parts = token.split(".");
    if (parts.length !== 2) return null;
    const [encoded, signature] = parts;
    if (encoded === undefined || signature === undefined || signature.length !== 64) return null;
    let accountId: string;
    try {
      accountId = Buffer.from(encoded, "base64url").toString("utf8");
    } catch {
      return null;
    }
    if (!isValidAccountId(accountId)) return null;
    const expected = createHmac("sha256", secret).update(encoded).digest("hex");
    const left = Buffer.from(signature, "hex");
    const right = Buffer.from(expected, "hex");
    if (left.length !== right.length || !timingSafeEqual(left, right)) return null;
    return { id: accountId, email: null, beta: true };
  };
}

/**
 * Server-side verifier for the online process (#1042): Supabase when
 * configured; the local E2E HMAC secret is accepted in addition only when
 * explicitly set (never in production). When neither is configured, returns
 * undefined and every guest/unverified connection is rejected (fail closed).
 */
export function createOnlineAccessTokenVerifier(
  env: Env = process.env,
  fetchImpl: typeof fetch = fetch,
): AccessTokenVerifier | undefined {
  const supabase = readSupabasePublicConfig(env);
  const supabaseVerifier =
    supabase === null ? undefined : createSupabaseTokenVerifier(supabase, fetchImpl, env);
  const testSecret = trimmed(env, "ONLINE_TEST_AUTH_SECRET");
  const testVerifier = testSecret === "" ? undefined : createTestTokenVerifier(testSecret);
  if (supabaseVerifier !== undefined && testVerifier !== undefined) {
    return async (token: string) => {
      const account = await supabaseVerifier(token);
      if (account !== null) return account;
      return testVerifier(token);
    };
  }
  return supabaseVerifier ?? testVerifier;
}
