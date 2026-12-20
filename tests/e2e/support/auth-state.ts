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

export const E2E_EXTRA_ACCOUNTS = Array.from({ length: 12 }, (_, index) => ({
  id: `100000${String(index + 2).padStart(2, "0")}-0000-4000-8000-000000000000`,
  email: `e2e${index + 1}@riftbound.gg`,
  password: E2E_PLAYER_PASSWORD,
}));

export const AUTH_STATE_PATH = path.join(AUTH_DIR, "player.json");
export const AUTH_STATE_PATHS = [
  AUTH_STATE_PATH,
  ...E2E_EXTRA_ACCOUNTS.map((_, index) => path.join(AUTH_DIR, `account-${index + 1}.json`)),
];

export const MOCK_SUPABASE_PORT = Number(process.env.MOCK_SUPABASE_PORT ?? 54399) || 54399;
export const MOCK_SUPABASE_URL = `http://127.0.0.1:${MOCK_SUPABASE_PORT}`;
export const MOCK_SUPABASE_ANON_KEY = "test-anon-key";
