/**
 * Versão nova do site numa aba aberta (#1459). A Vercel atende a aba pela
 * publicação dela, então só uma carga de documento traz a nova. Aqui fica o que
 * não é React: ler a versão no ar e decidir se a próxima troca de página pode
 * carregá-la sozinha (uma vez por versão).
 */

export const TRIED_VERSION_KEY = "riftbound.update.tried";

/** Id da publicação desta página; o Next lê o `data-dpl-id` do <html> para o global. */
export function pageVersion(): string | null {
  const scope = globalThis as {
    NEXT_DEPLOYMENT_ID?: unknown;
    __RIFTBOUND_E2E_DPL__?: unknown;
  };
  const injected = process.env.NEXT_PUBLIC_E2E === "1" ? scope.__RIFTBOUND_E2E_DPL__ : undefined;
  const id = injected ?? scope.NEXT_DEPLOYMENT_ID;
  return typeof id === "string" && id !== "" ? id : null;
}

/** Versão no ar, ou null (sem id, erro na rota, resposta estranha). */
export async function fetchLiveVersion(fetcher: typeof fetch = fetch): Promise<string | null> {
  try {
    // Sem cookies e sem cabeçalhos: nada que prenda o pedido à publicação da aba.
    const response = await fetcher("/version", { cache: "no-store", credentials: "omit" });
    if (!response.ok) return null;
    const body = (await response.json()) as { id?: unknown } | null;
    const id = body?.id;
    return typeof id === "string" && id !== "" ? id : null;
  } catch {
    return null;
  }
}

/** Já tentamos carregar esta versão? Sem sessionStorage, conta como tentada. */
export function claimAutoLoad(version: string, storage: () => Storage): boolean {
  try {
    const store = storage();
    if (store.getItem(TRIED_VERSION_KEY) === version) return false;
    store.setItem(TRIED_VERSION_KEY, version);
    return true;
  } catch {
    return false;
  }
}
