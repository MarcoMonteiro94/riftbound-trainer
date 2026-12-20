/**
 * Configuração pública do Supabase Auth (F8, #1003). Só usa a chave pública
 * (publishable/anon); a service role/secret key nunca passa por aqui e fica
 * restrita ao servidor. Lê o env de forma dinâmica para o build não congelar
 * valores de runtime (E2E aponta para um mock local sem rede).
 */

export interface SupabasePublicConfig {
  readonly url: string;
  readonly anonKey: string;
}

type Env = Readonly<Record<string, string | undefined>>;

function trimmed(env: Env, name: string): string {
  const value = env[name]?.trim();
  return value === undefined || value === "" ? "" : value;
}

/** URL + chave pública, ou `null` quando as contas não estão configuradas. */
export function readSupabasePublicConfig(env: Env = process.env): SupabasePublicConfig | null {
  const url = trimmed(env, "NEXT_PUBLIC_SUPABASE_URL") || trimmed(env, "SUPABASE_URL");
  const anonKey =
    trimmed(env, "NEXT_PUBLIC_SUPABASE_ANON_KEY") ||
    trimmed(env, "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY") ||
    trimmed(env, "SUPABASE_ANON_KEY") ||
    trimmed(env, "SUPABASE_PUBLISHABLE_KEY");
  if (url === "" || anonKey === "") return null;
  return { url: url.replace(/\/+$/, ""), anonKey };
}

/** As contas reais estão ligadas? */
export function isSupabaseConfigured(env: Env = process.env): boolean {
  return readSupabasePublicConfig(env) !== null;
}
