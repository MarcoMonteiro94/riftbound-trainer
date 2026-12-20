/**
 * Offline-safe navigation (#997): the Next client router fetches an RSC payload
 * that cannot be cached for every query, so while offline a route change uses a
 * document navigation answered by the service worker's cached shell.
 */

export interface RouterLike {
  push(href: string): void;
  replace(href: string): void;
}

export function isOfflineBrowser(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

export function navigateTo(router: RouterLike, href: string): void {
  if (isOfflineBrowser()) {
    window.location.assign(href);
    return;
  }
  router.push(href);
}

export function replaceTo(router: RouterLike, href: string): void {
  if (isOfflineBrowser()) {
    window.location.replace(href);
    return;
  }
  router.replace(href);
}
