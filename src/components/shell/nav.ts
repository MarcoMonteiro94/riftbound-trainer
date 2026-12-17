export type NavIcon = "home" | "play" | "cards" | "decks" | "you";

export interface NavItem {
  readonly href: string;
  readonly label: string;
  readonly icon: NavIcon;
}

export interface MobileTabItem extends NavItem {
  readonly elevated?: boolean;
}

/** Desktop sidebar navigation (Proposta C: Home / Play / Cards / Decks). */
export const NAV_ITEMS: readonly NavItem[] = [
  { href: "/", label: "Home", icon: "home" },
  { href: "/play", label: "Play", icon: "play" },
  { href: "/cards", label: "Cards", icon: "cards" },
  { href: "/decks", label: "Decks", icon: "decks" },
];

/** Mobile bottom tabs: five slots, with Play elevated in the centre. */
export const MOBILE_TAB_ITEMS: readonly MobileTabItem[] = [
  { href: "/", label: "Home", icon: "home" },
  { href: "/cards", label: "Cards", icon: "cards" },
  { href: "/play", label: "Play", icon: "play", elevated: true },
  { href: "/decks", label: "Decks", icon: "decks" },
  { href: "/login", label: "You", icon: "you" },
];

/** True when `pathname` is `href` or one of its sub-routes. */
export function isActivePath(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * Routes that own the viewport: the match table (focus mode, also the guided
 * tutorial) and the full-bleed login screen do not render the workspace shell.
 */
export function hidesSiteShell(pathname: string): boolean {
  return (
    isActivePath(pathname, "/practice") ||
    isActivePath(pathname, "/tutorial") ||
    isActivePath(pathname, "/login") ||
    isActivePath(pathname, "/dev")
  );
}
