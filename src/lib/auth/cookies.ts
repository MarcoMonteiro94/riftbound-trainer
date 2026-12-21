/**
 * Política de persistência dos cookies de sessão (#1128). O `@supabase/ssr`
 * grava os cookies com `maxAge` fixo de 400 dias; quando "Keep me signed in"
 * está desmarcado removemos `maxAge`/`expires` das opções de escrita para o
 * navegador guardar um cookie de sessão, preservando as deleções (`maxAge: 0`).
 * Um cookie marcador de sessão acompanha a sessão para o proxy manter a mesma
 * política nos refreshes de token.
 */

export const SESSION_ONLY_COOKIE = "rb-session-only";
export const SESSION_ONLY_COOKIE_VALUE = "1";

export function cookieIsDeletion(options: { readonly maxAge?: number | undefined }): boolean {
  return options.maxAge === 0;
}

/**
 * Devolve as opções do cookie com a persistência pedida: `persistent` mantém
 * as opções originais; `false` remove `maxAge`/`expires` (cookie de sessão),
 * exceto em deleções.
 */
export function applyCookiePersistence<T extends object>(options: T, persistent: boolean): T {
  if (persistent) return options;
  const record = options as T & { readonly maxAge?: number | undefined };
  if (cookieIsDeletion(record)) return options;
  const session = { ...options } as Record<string, unknown>;
  delete session.maxAge;
  delete session.expires;
  return session as unknown as T;
}

export function isSessionOnlyHint(value: string | undefined): boolean {
  return value === SESSION_ONLY_COOKIE_VALUE;
}
