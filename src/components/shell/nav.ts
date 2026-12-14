export type NavIcon = "play" | "cards" | "decks";

export interface NavItem {
  readonly href: string;
  readonly label: string;
  readonly icon: NavIcon;
}

/** Top-level navigation shared by the desktop header and the mobile tab bar. */
export const NAV_ITEMS: readonly NavItem[] = [
  { href: "/play", label: "Play", icon: "play" },
  { href: "/cards", label: "Cards", icon: "cards" },
  { href: "/decks", label: "Decks", icon: "decks" },
];

/** True when `pathname` is `href` or one of its sub-routes. */
export function isActivePath(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * Routes that own the viewport: the match table already provides a compact bar
 * and a way home, so the global header, footer and tab bar stay out of its way.
 */
export function hidesSiteShell(pathname: string): boolean {
  return isActivePath(pathname, "/practice") || isActivePath(pathname, "/dev");
}
