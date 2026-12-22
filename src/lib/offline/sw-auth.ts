/**
 * Comunicacao com o service worker para o estado de sessao (#1307): o botao
 * de Sign out espera o worker apagar o shell protegido e os caches de API/arte
 * antes de navegar, para que nenhuma pagina/pacote guardado sobreviva offline.
 */

const DEFAULT_TIMEOUT_MS = 1500;

export async function sendAuthStateToServiceWorker(
  signedIn: boolean,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<boolean> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return false;
  const timeout = <T>(fallback: T): Promise<T> =>
    new Promise((resolve) => setTimeout(() => resolve(fallback), timeoutMs));

  let worker: ServiceWorker | null = navigator.serviceWorker.controller ?? null;
  if (worker === null) {
    let registration: ServiceWorkerRegistration | null | undefined;
    try {
      registration = await Promise.race([
        navigator.serviceWorker.getRegistration(),
        timeout(undefined),
      ]);
    } catch {
      return false;
    }
    if (!registration) return false;
    worker = registration.active ?? null;
    if (worker === null) {
      try {
        const ready = await Promise.race([navigator.serviceWorker.ready, timeout(null)]);
        worker = ready?.active ?? null;
      } catch {
        return false;
      }
    }
  }
  if (worker === null) return false;
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(ok);
    };
    const timer = setTimeout(() => finish(false), timeoutMs);
    try {
      const channel = new MessageChannel();
      channel.port1.onmessage = () => finish(true);
      worker!.postMessage({ type: "AUTH_STATE", signedIn }, [channel.port2]);
    } catch {
      finish(false);
    }
  });
}
