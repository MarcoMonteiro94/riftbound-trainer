"use client";

/**
 * Offline status and PWA lifecycle (#997): listens to online/offline, registers
 * the service worker in production only, offers a controlled reload when a new
 * version is waiting (the worker, or a newer deployment, #1459), and hydrates IndexedDB-backed preferences/history.
 *
 * When the browser is offline internal anchor clicks become document
 * navigations so the service worker can answer with its cached app shell
 * (Next's client router would request an RSC payload that is not cached).
 */

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import { setNewVersionLoader } from "@/lib/offline/navigation";
import { hydratePreferencesFromIdb } from "@/lib/offline/store";
import { createSwUpdate } from "@/lib/offline/sw-update";
import { NO_HOLDS, subscribeUpdateHolds, updateHolds } from "@/lib/offline/update-hold";
import { claimAutoLoad, fetchLiveVersion, pageVersion } from "@/lib/offline/version-update";
import { hydrateHistoryFromIdb } from "@/lib/sim/client/match-store";
import { isTableRoute } from "@/components/shell/nav";
import { THEME_STORAGE_KEY } from "@/components/shell/theme";
import styles from "./offline.module.css";

function subscribeOnline(onChange: () => void): () => void {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

function onlineSnapshot(): boolean {
  return navigator.onLine !== false;
}

/** True while the browser reports a connection; SSR renders online. */
export function useIsOnline(): boolean {
  return useSyncExternalStore(subscribeOnline, onlineSnapshot, () => true);
}

export function isOfflineNow(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

interface OfflineContextValue {
  readonly updateAvailable: boolean;
  /** Mesa na tela: o aviso vai só no cartão de resultado. */
  readonly inTable: boolean;
  readonly applyUpdate: () => void;
}

const OfflineContext = createContext<OfflineContextValue>({
  updateAvailable: false,
  inTable: false,
  applyUpdate: () => {},
});

export function useOfflineUpdate(): OfflineContextValue {
  return useContext(OfflineContext);
}

const VERSION_CHECK_MS = 5 * 60_000;

/** Versão no ar; sem id na página (local, Docker) ou sem internet, nem pergunta. */
async function liveVersionNow(): Promise<string | null> {
  if (pageVersion() === null || isOfflineNow()) return null;
  return fetchLiveVersion();
}

/** O aviso em si; `inline` é a versão dentro do cartão de resultado. */
function UpdateBanner({
  inline,
  onReload,
}: {
  readonly inline?: boolean;
  readonly onReload: () => void;
}) {
  return (
    <div
      className={inline ? styles.updateInline : styles.updateToast}
      role="status"
      aria-live="polite"
      data-testid="offline-update-banner"
    >
      <span>A new version is ready.</span>
      <button type="button" className={styles.updateButton} onClick={onReload}>
        Reload
      </button>
    </div>
  );
}

/** Aviso da página, no fluxo (o SiteShell escolhe o lugar): flutuando cobria botões. */
export function PageUpdateNotice() {
  const { updateAvailable, inTable, applyUpdate } = useOfflineUpdate();
  const pathname = usePathname() ?? "/";
  if (!updateAvailable || inTable || isTableRoute(pathname)) return null;
  return <UpdateBanner onReload={applyUpdate} />;
}

/** Aviso no resultado da partida (#1459): no fluxo do cartão, sem cobrir nada. */
export function ResultUpdateNotice() {
  const { updateAvailable, applyUpdate } = useOfflineUpdate();
  return updateAvailable ? <UpdateBanner inline onReload={applyUpdate} /> : null;
}

const NO_INTERCEPT =
  '[data-testid="match-table"], [data-testid="series-sideboard"], [data-testid="deck-editor"], [data-testid="online-lobby"], [data-testid="deck-import"], [data-no-offline-intercept]';

/** Returns the internal URL to intercept for an offline click, or null when the click is left alone. */
export function offlineInterceptTarget(event: MouseEvent, skip: string = NO_INTERCEPT): URL | null {
  if (event.defaultPrevented || event.button !== 0) return null;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;
  const target = event.target instanceof Element ? event.target.closest("a[href]") : null;
  if (!(target instanceof HTMLAnchorElement)) return null;
  if (target.target && target.target !== "_self") return null;
  if (target.hasAttribute("download")) return null;
  if (target.closest(skip) !== null) return null;
  const url = new URL(target.href, window.location.href);
  if (url.origin !== window.location.origin) return null;
  if (
    url.pathname === window.location.pathname &&
    url.search === window.location.search &&
    url.hash !== ""
  ) {
    return null;
  }
  if (url.pathname === window.location.pathname && url.hash === "" && url.search === "") {
    return null;
  }
  return url;
}

function serviceWorkerEnabled(): boolean {
  if (process.env.NODE_ENV !== "production") return false;
  // E2E sets NEXT_PUBLIC_E2E=1 on the production build for dev hooks: keep the
  // service worker off there except for the offline spec's explicit opt-in.
  if (
    process.env.NEXT_PUBLIC_E2E === "1" &&
    (window as Window & { __RIFTBOUND_E2E_SW__?: unknown }).__RIFTBOUND_E2E_SW__ !== true
  ) {
    return false;
  }
  return typeof navigator !== "undefined" && "serviceWorker" in navigator;
}

export function OfflineProvider({
  children,
  signedIn = false,
}: {
  readonly children: ReactNode;
  /** Sessão logada atual (#1042): o SW só serve shell protegido offline quando true. */
  readonly signedIn?: boolean;
}) {
  const [workerWaiting, setWorkerWaiting] = useState(false);
  const [liveVersion, setLiveVersion] = useState<string | null>(null);
  const holds = useSyncExternalStore(subscribeUpdateHolds, updateHolds, () => NO_HOLDS);
  const pathname = usePathname();
  const shownPath = useRef(pathname);
  const [swUpdate] = useState(() =>
    createSwUpdate({
      hasController: () => navigator.serviceWorker.controller !== null,
      reload: () => window.location.reload(),
      onChange: setWorkerWaiting,
    }),
  );
  const online = useIsOnline();

  useEffect(() => {
    let cancelled = false;
    void hydratePreferencesFromIdb(window.localStorage)
      .then((restored) => {
        if (cancelled || restored === 0) return;
        try {
          const theme = window.localStorage.getItem(THEME_STORAGE_KEY);
          if (theme === "light" || theme === "dark") {
            document.documentElement.setAttribute("data-theme", theme);
          }
        } catch {
          // Storage blocked.
        }
      })
      .catch(() => {});
    void hydrateHistoryFromIdb(window.localStorage).catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!serviceWorkerEnabled()) return;
    let disposed = false;

    const markWaiting = (worker: ServiceWorker | null) => {
      if (disposed) return;
      swUpdate.markWaiting(worker);
    };

    const watchInstalling = (worker: ServiceWorker | null) => {
      if (worker === null) return;
      worker.addEventListener("statechange", () => {
        if (disposed) return;
        if (worker.state === "installed") markWaiting(worker);
      });
    };

    const onControllerChange = () => {
      if (disposed) return;
      swUpdate.handleControllerChange();
    };
    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);

    navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .then((registered) => {
        if (disposed) return;
        if (registered.waiting) markWaiting(registered.waiting);
        watchInstalling(registered.installing);
        registered.addEventListener("updatefound", () => watchInstalling(registered.installing));
      })
      .catch(() => {
        // Registration failure (insecure origin, private mode) leaves the app working online.
      });

    return () => {
      disposed = true;
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
    };
  }, [swUpdate]);

  useEffect(() => {
    if (!serviceWorkerEnabled()) return;
    let disposed = false;
    const send = (worker: ServiceWorker | null | undefined) => {
      if (worker === null || worker === undefined) return;
      try {
        worker.postMessage({ type: "AUTH_STATE", signedIn });
      } catch {
        // Worker went away; the next load posts the state again.
      }
    };
    const post = async () => {
      try {
        const registration = await navigator.serviceWorker.ready;
        if (disposed) return;
        send(navigator.serviceWorker.controller ?? registration.active);
      } catch {
        // No registration yet.
      }
    };
    void post();
    const onChange = () => void post();
    navigator.serviceWorker.addEventListener("controllerchange", onChange);
    return () => {
      disposed = true;
      navigator.serviceWorker.removeEventListener("controllerchange", onChange);
    };
  }, [signedIn]);

  useEffect(() => {
    if (online) return;
    const onClick = (event: MouseEvent) => {
      const url = offlineInterceptTarget(event);
      if (url === null) return;
      event.preventDefault();
      const next = `${url.pathname}${url.search}`;
      window.history.pushState(null, "", next);
      window.location.replace(next);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [online]);

  const newVersion = liveVersion !== null && liveVersion !== pageVersion() ? liveVersion : null;

  // Ao abrir e a cada troca de página.
  useEffect(() => {
    shownPath.current = pathname;
    void liveVersionNow().then((live) => {
      if (live !== null) setLiveVersion(live);
    });
  }, [pathname]);

  // Ao voltar para a aba e a cada 5 minutos com ela visível.
  useEffect(() => {
    const whenVisible = () => {
      if (document.visibilityState !== "visible") return;
      void liveVersionNow().then((live) => {
        if (live !== null) setLiveVersion(live);
      });
    };
    document.addEventListener("visibilitychange", whenVisible);
    const timer = window.setInterval(whenVisible, VERSION_CHECK_MS);
    return () => {
      document.removeEventListener("visibilitychange", whenVisible);
      window.clearInterval(timer);
    };
  }, []);

  // Fora de partida e sem nada a perder, a próxima troca de página é um documento novo.
  useEffect(() => {
    if (newVersion === null || !online) return;
    const take = () => {
      const { live, unsaved } = updateHolds();
      return !live && !unsaved && claimAutoLoad(newVersion, () => window.sessionStorage);
    };
    const onClick = (event: MouseEvent) => {
      const url = offlineInterceptTarget(event, "[data-no-offline-intercept]");
      if (url === null || !take()) return;
      event.preventDefault();
      window.location.assign(`${url.pathname}${url.search}${url.hash}`);
    };
    const onPopState = () => {
      if (window.location.pathname !== shownPath.current && take()) window.location.reload();
    };
    setNewVersionLoader(take);
    document.addEventListener("click", onClick, true);
    window.addEventListener("popstate", onPopState);
    return () => {
      setNewVersionLoader(null);
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("popstate", onPopState);
    };
  }, [newVersion, online]);

  const updateAvailable = (workerWaiting || newVersion !== null) && !holds.live;

  const applyUpdate = () => {
    if (workerWaiting) swUpdate.applyUpdate();
    else window.location.reload();
  };

  return (
    <OfflineContext.Provider value={{ updateAvailable, inTable: holds.table, applyUpdate }}>
      {children}
    </OfflineContext.Provider>
  );
}
