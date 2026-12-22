/**
 * Estado de sessão autenticada dos E2E (#1042): o projeto `auth` faz login real
 * no mock local do GoTrue para o jogador padrão e para contas extras usadas
 * quando um cenário precisa de 2+ contas distintas (dois assentos online não
 * podem compartilhar a mesma conta). Nunca há bypass em produção.
 */
import path from "node:path";

const AUTH_DIR = path.join(process.cwd(), "test-results", ".auth");

export const E2E_PLAYER_EMAIL = "player@riftbound.gg";
export const E2E_PLAYER_PASSWORD = "correcthorse";
export const E2E_PLAYER_ID = "11111111-1111-4111-8111-111111111111";
export const E2E_PREMIUM_EMAIL = "premium@riftbound.gg";
export const E2E_PREMIUM_ID = "22222222-2222-4222-8222-222222222222";
/** Conta criada depois do corte beta (#1209): não vê Stats/Leaderboard/Ranked. */
export const E2E_NON_BETA_EMAIL = "new@riftbound.gg";
export const E2E_NON_BETA_ID = "55555555-5555-4555-8555-555555555555";
/** Conta nova liberada pela allowlist `BETA_ALLOWLIST_EMAILS` (#1209). */
export const E2E_ALLOWLISTED_EMAIL = "allowlisted@riftbound.gg";
export const E2E_ALLOWLISTED_ID = "66666666-6666-4666-8666-666666666666";
/** Corte e allowlist usados pelo app e pelo servidor WS nos E2E (#1209). */
export const E2E_BETA_CUTOFF = "2026-12-01T00:00:00.000Z";
export const E2E_BETA_ALLOWLIST = E2E_ALLOWLISTED_EMAIL;

export const E2E_EXTRA_ACCOUNTS = Array.from({ length: 24 }, (_, index) => ({
  id: `100000${String(index + 2).padStart(2, "0")}-0000-4000-8000-000000000000`,
  email: `e2e${index + 1}@riftbound.gg`,
  password: E2E_PLAYER_PASSWORD,
}));

export const AUTH_STATE_PATH = path.join(AUTH_DIR, "player.json");
/** Contas 13–24 são exclusivas dos workers online (sem colidir com paths fixos de outros specs). */
export const E2E_ONLINE_ACCOUNT_OFFSET = 12;
export const AUTH_STATE_PATHS = [
  AUTH_STATE_PATH,
  ...E2E_EXTRA_ACCOUNTS.map((_, index) => path.join(AUTH_DIR, `account-${index + 1}.json`)),
];
export const NON_BETA_AUTH_STATE_PATH = path.join(AUTH_DIR, "non-beta.json");
export const ALLOWLISTED_AUTH_STATE_PATH = path.join(AUTH_DIR, "allowlisted.json");

/** Workers paralelos do projeto `online`; cada um sobe o servidor numa porta e usa contas próprias (#1226). */
export const ONLINE_E2E_WORKERS = Number(process.env.E2E_ONLINE_WORKERS ?? 2) || 2;

export const MOCK_SUPABASE_PORT = Number(process.env.MOCK_SUPABASE_PORT ?? 54399) || 54399;
export const MOCK_SUPABASE_URL = `http://127.0.0.1:${MOCK_SUPABASE_PORT}`;
export const MOCK_SUPABASE_ANON_KEY = "test-anon-key";
/** Chave falsa `sb_secret_*` para o mock admin do GoTrue nos E2E (#1320). */
export const MOCK_SUPABASE_SECRET_KEY = "sb_secret_e2e_test_key";
