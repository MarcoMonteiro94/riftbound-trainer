/**
 * Client admin do Supabase Auth para os convites (#1320). A
 * `SUPABASE_SECRET_KEY` só é lida aqui (módulo `server-only`, importado apenas
 * por server actions/rotas/páginas); nunca vai ao bundle do cliente, a log ou a
 * teste. Sem a chave os convites ficam desligados e o resto do site segue.
 */
import "server-only";
import { createClient } from "@supabase/supabase-js";
import { readSupabasePublicConfig } from "./config";
import { fetchWithTimeout } from "./fetch";
import { InviteAdminError, type InviteAdminClient } from "./invite-admin-types";

type Env = Readonly<Record<string, string | undefined>>;

function trimmed(env: Env, name: string): string {
  return env[name]?.trim() ?? "";
}

export function readSupabaseSecretKey(env: Env = process.env): string {
  return trimmed(env, "SUPABASE_SECRET_KEY");
}

/** URL do Auth (pública, sem segredo) para o client admin. */
function adminAuthUrl(env: Env): string | null {
  const publicUrl = readSupabasePublicConfig(env)?.url;
  if (publicUrl !== undefined) return publicUrl;
  const fallback = trimmed(env, "NEXT_PUBLIC_SUPABASE_URL") || trimmed(env, "SUPABASE_URL");
  return fallback === "" ? null : fallback.replace(/\/+$/, "");
}

/** Convites configurados: URL + `SUPABASE_SECRET_KEY` presentes. */
export function invitesConfigured(env: Env = process.env): boolean {
  return readSupabaseSecretKey(env) !== "" && adminAuthUrl(env) !== null;
}

interface AdminErrorLike {
  readonly code?: string | undefined;
  readonly status?: number | undefined;
  readonly message?: string | undefined;
}

function isEmailTaken(error: AdminErrorLike): boolean {
  const code = `${error.code ?? ""}`.toLowerCase();
  const message = `${error.message ?? ""}`.toLowerCase();
  return (
    code === "email_exists" ||
    code === "user_already_exists" ||
    code === "422" ||
    message.includes("already been registered") ||
    message.includes("already exists") ||
    message.includes("already registered")
  );
}

function isUserNotFound(error: AdminErrorLike): boolean {
  const code = `${error.code ?? ""}`.toLowerCase();
  const message = `${error.message ?? ""}`.toLowerCase();
  return code === "user_not_found" || error.status === 404 || message.includes("user not found");
}

function mapAdminError(error: unknown, allowNotFound: boolean): InviteAdminError {
  const candidate = (error ?? {}) as AdminErrorLike;
  if (isEmailTaken(candidate)) return new InviteAdminError("email_taken");
  if (isUserNotFound(candidate)) {
    return new InviteAdminError(allowNotFound ? "user_not_found" : "unavailable");
  }
  return new InviteAdminError("unavailable");
}

/**
 * Cria o client admin sob demanda ou devolve `null` quando falta a chave.
 * `createClient` recebe só a chave secreta no servidor e sem persistir sessão.
 */
export function createInviteAdminClient(env: Env = process.env): InviteAdminClient | null {
  const secretKey = readSupabaseSecretKey(env);
  const url = adminAuthUrl(env);
  if (secretKey === "" || url === null) return null;
  const supabase = createClient(url, secretKey, {
    // As chamadas admin também têm timeout duro (#1320): Auth lento não segura
    // transação, linha travada nem conexão do pool.
    global: { fetch: fetchWithTimeout() },
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  });

  return {
    async createUser(input) {
      try {
        const { data, error } = await supabase.auth.admin.createUser({
          email: input.email,
          email_confirm: input.emailConfirm,
        });
        if (error !== null || data.user === null) {
          throw mapAdminError(error, false);
        }
        return { userId: data.user.id };
      } catch (error) {
        if (error instanceof InviteAdminError) throw error;
        throw mapAdminError(error, false);
      }
    },
    async getUserById(userId) {
      try {
        const { data, error } = await supabase.auth.admin.getUserById(userId);
        if (error !== null || data.user === null) {
          throw mapAdminError(error, true);
        }
        const raw = data.user.last_sign_in_at;
        const lastSignInAt = typeof raw === "string" && raw.trim() !== "" ? raw : null;
        return { userId, lastSignInAt };
      } catch (error) {
        if (error instanceof InviteAdminError) throw error;
        throw mapAdminError(error, true);
      }
    },
    async updateUserEmail(input) {
      try {
        const { data, error } = await supabase.auth.admin.updateUserById(input.userId, {
          email: input.email,
          email_confirm: input.emailConfirm,
        });
        if (error !== null || data.user === null) {
          throw mapAdminError(error, true);
        }
      } catch (error) {
        if (error instanceof InviteAdminError) throw error;
        throw mapAdminError(error, true);
      }
    },
    async deleteUser(userId) {
      try {
        const { error } = await supabase.auth.admin.deleteUser(userId);
        if (error !== null) throw mapAdminError(error, true);
      } catch (error) {
        if (error instanceof InviteAdminError) throw error;
        throw mapAdminError(error, true);
      }
    },
  };
}
