import { COSMETICS_ENABLED } from "@/lib/cosmetics";

export type NavIcon =
  "home" | "play" | "cards" | "decks" | "you" | "stats" | "leaderboard" | "feedback";

export interface NavItem {
  readonly href: string;
  readonly label: string;
  readonly icon: NavIcon;
  /** Restrito a contas beta (#1209): oculto na navegação de usuários novos. */
  readonly beta?: boolean;
}

export interface MobileTabItem extends NavItem {
  readonly elevated?: boolean;
}

/** Desktop sidebar navigation (Proposta C: Home / Play / Cards / Decks plus You / Stats / Leaderboard, S9 #1107). */
export const NAV_ITEMS: readonly NavItem[] = [
  { href: "/", label: "Home", icon: "home" },
  { href: "/play", label: "Play", icon: "play" },
  { href: "/cards", label: "Cards", icon: "cards" },
  { href: "/decks", label: "Decks", icon: "decks" },
  { href: "/you", label: "You", icon: "you", beta: true },
  { href: "/stats", label: "Stats", icon: "stats", beta: true },
  { href: "/leaderboard", label: "Leaderboard", icon: "leaderboard", beta: true },
  { href: "/feedback", label: "Feedback", icon: "feedback" },
];

/** Mobile bottom tabs: five slots, with Play elevated in the centre; You points to /you (S9 #1107). */
export const MOBILE_TAB_ITEMS: readonly MobileTabItem[] = [
  { href: "/", label: "Home", icon: "home" },
  { href: "/cards", label: "Cards", icon: "cards" },
  { href: "/play", label: "Play", icon: "play", elevated: true },
  { href: "/decks", label: "Decks", icon: "decks" },
  { href: "/you", label: "You", icon: "you", beta: true },
];

/** Nav visível para o usuário: itens beta somem quando a conta não tem acesso (#1209). */
export function visibleNavItems<T extends NavItem>(
  items: readonly T[],
  betaAccess: boolean,
): readonly T[] {
  return betaAccess ? items : items.filter((item) => item.beta !== true);
}

/** True when `pathname` is `href` or one of its sub-routes. */
export function isActivePath(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * Sidebar/tab active state: `/online` belongs to Play so the hub highlights
 * where the player is, while the topbar breadcrumb still says Online.
 */
export function isNavActive(pathname: string, href: string): boolean {
  if (isActivePath(pathname, href)) return true;
  return href === "/play" && isActivePath(pathname, "/online");
}

/** The replay screens (#1424) own the viewport like the match table. */
function isReplayPath(pathname: string): boolean {
  return (
    isActivePath(pathname, "/play/replay") ||
    isActivePath(pathname, "/replay") ||
    /^\/you\/matches\/[^/]+\/replay\/?$/.test(pathname)
  );
}

/**
 * Telas de mesa (partida, sala, espectador, replay): o aviso de versão nova não
 * entra no fluxo delas (#1459).
 */
export function isTableRoute(pathname: string): boolean {
  return (
    ["/practice", "/tutorial", "/online/room", "/online/watch"].some((href) =>
      isActivePath(pathname, href),
    ) || isReplayPath(pathname)
  );
}

/**
 * Routes that own the viewport: the match table (focus mode, also the guided
 * tutorial), the online room/spectator board and the full-bleed login screen
 * do not render the workspace shell. Guests at `/` see the public landing
 * (#1043), whose header/footer have only public links; signed-in users keep
 * the workspace shell on `/`.
 */
export function hidesSiteShell(pathname: string, signedIn = true): boolean {
  if (pathname === "/" && !signedIn) return true;
  return (
    isActivePath(pathname, "/practice") ||
    isActivePath(pathname, "/tutorial") ||
    isActivePath(pathname, "/login") ||
    isActivePath(pathname, "/invite") ||
    isActivePath(pathname, "/account") ||
    isActivePath(pathname, "/dev") ||
    isActivePath(pathname, "/online/room") ||
    isActivePath(pathname, "/online/watch") ||
    isReplayPath(pathname)
  );
}

/** Topbar breadcrumb label for a shell route; the hub has its own section. */
export function sectionLabel(pathname: string): string {
  for (const item of NAV_ITEMS) {
    if (isActivePath(pathname, item.href)) return item.label;
  }
  if (isActivePath(pathname, "/online")) return "Online";
  if (COSMETICS_ENABLED && isActivePath(pathname, "/cosmetics")) return "Cosmetics";
  return "Workspace";
}
