"use client";

import { usePathname } from "next/navigation";
import { Layers, LibraryBig, Play, type LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { hidesSiteShell, isActivePath, NAV_ITEMS, type NavIcon } from "./nav";
import { ThemeToggle } from "./ThemeToggle";
import styles from "./SiteShell.module.css";

const ICONS: Record<NavIcon, LucideIcon> = {
  play: Play,
  cards: Layers,
  decks: LibraryBig,
};

const FOOTER_COLUMNS = [
  {
    title: "Play",
    links: [
      { href: "/play", label: "Play a match" },
      { href: "/practice?vs=bot", label: "Face the bot" },
      { href: "/practice?vs=hotseat", label: "Hot-seat" },
    ],
  },
  {
    title: "Library",
    links: [{ href: "/cards", label: "Card library" }],
  },
  {
    title: "Decks",
    links: [
      { href: "/decks", label: "Saved collection" },
      { href: "/decks/new", label: "Build a deck" },
      { href: "/decks/import", label: "Import a deck list" },
    ],
  },
] as const;

function Brand() {
  return (
    <Link href="/" className={styles.brand} aria-label="Riftbound Trainer home">
      <span className={styles.brandMark} aria-hidden="true" />
      <span className={styles.brandName}>
        Riftbound<span className={styles.brandThin}> Trainer</span>
      </span>
    </Link>
  );
}

function NavLinks({ variant, pathname }: { variant: "header" | "tabs"; pathname: string }) {
  return (
    <nav
      aria-label={variant === "header" ? "Main" : "Primary"}
      className={variant === "header" ? styles.nav : styles.tabBar}
      data-testid={variant === "tabs" ? "mobile-tab-bar" : undefined}
    >
      {NAV_ITEMS.map((item) => {
        const Icon = ICONS[item.icon];
        const active = isActivePath(pathname, item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={
              variant === "header"
                ? active
                  ? `${styles.navLink} ${styles.navLinkActive}`
                  : styles.navLink
                : active
                  ? `${styles.tabLink} ${styles.tabLinkActive}`
                  : styles.tabLink
            }
          >
            {variant === "tabs" && <Icon aria-hidden="true" size={22} strokeWidth={1.8} />}
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

function SiteFooter() {
  return (
    <footer className={styles.footer} data-testid="site-footer">
      <div className={styles.footerInner}>
        <div className={styles.footerBrand}>
          <Brand />
          <p className={styles.footerTagline}>
            A fan-made simulator and trainer for the Riftbound card game.
          </p>
        </div>
        {FOOTER_COLUMNS.map((column) => (
          <div key={column.title} className={styles.footerColumn}>
            <h2 className={styles.footerHeading}>{column.title}</h2>
            <ul className={styles.footerList}>
              {column.links.map((link) => (
                <li key={link.href}>
                  <Link href={link.href} className={styles.footerLink}>
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
        <div className={styles.footerColumn}>
          <h2 className={styles.footerHeading}>About &amp; legal</h2>
          <p className={styles.footerNote}>
            Card data and art come from Riftcodex. Riftbound and all card art belong to Riot Games.
          </p>
          <p className={styles.footerNote}>
            Riftbound Trainer is a fan-made project and is not affiliated with or endorsed by Riot
            Games.
          </p>
        </div>
      </div>
      <div className={styles.footerBase}>
        <p>Built for practice, deck building and learning the game.</p>
        <a
          href="https://cmsassets.rgpub.io/"
          className={styles.footerLink}
          rel="noreferrer"
          target="_blank"
        >
          Card art source
        </a>
      </div>
    </footer>
  );
}

export function SiteShell({ children }: { readonly children: ReactNode }) {
  const pathname = usePathname() ?? "/";
  if (hidesSiteShell(pathname)) return <>{children}</>;

  return (
    <div className={styles.shell}>
      <a href="#main-content" className={styles.skipLink}>
        Skip to main content
      </a>
      <header className={styles.header} data-testid="site-header">
        <div className={styles.headerInner}>
          <Brand />
          <NavLinks variant="header" pathname={pathname} />
          <div className={styles.headerActions}>
            <ThemeToggle />
            <Link href="/play" className={styles.cta}>
              Play now
            </Link>
          </div>
        </div>
      </header>
      <div id="main-content" className={styles.content} tabIndex={-1}>
        {children}
      </div>
      <SiteFooter />
      <NavLinks variant="tabs" pathname={pathname} />
    </div>
  );
}
