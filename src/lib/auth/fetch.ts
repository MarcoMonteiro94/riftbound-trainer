/**
 * Timeout duro para as chamadas do app ao Supabase Auth (#1062): o callback do
 * OAuth, o login por e-mail e a validação de sessão (`getUser`) não podem
 * pendurar o request quando o GoTrue está lento. O fetch aborta e o chamador
 * cai no erro/guest seguro (nunca credenciais válidas por timeout).
 */

export const AUTH_FETCH_TIMEOUT_MS = 5000;

/** Wraps a fetch implementation so the whole request (including body) aborts after `timeoutMs`. */
export function fetchWithTimeout(
  timeoutMs: number = AUTH_FETCH_TIMEOUT_MS,
  baseFetch: typeof fetch = fetch,
): typeof fetch {
  return (input, init) => {
    const timeout = AbortSignal.timeout(timeoutMs);
    const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
    return baseFetch(input, { ...init, signal });
  };
}
