"use client";

import { PageUpdateNotice } from "@/components/offline/OfflineProvider";
import { usePathname } from "next/navigation";
import {
  ChartColumn,
  ChevronRight,
  Crown,
  Eye,
  House,
  Layers,
  LibraryBig,
  LogIn,
  MessageSquare,
  Palette,
  Play,
  Plus,
  Search,
  Trophy,
  User,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import {
  hidesSiteShell,
  isActivePath,
  isNavActive,
  MOBILE_TAB_ITEMS,
  NAV_ITEMS,
  sectionLabel,
  visibleNavItems,
  type NavIcon,
} from "./nav";
import { MusicControl, MusicPopover } from "@/components/audio/MusicControl";
import { MUSIC_ENABLED } from "@/components/audio/music-store";
import { COSMETICS_ENABLED } from "@/lib/cosmetics";
import { OfflineStatusBanner } from "@/components/offline/OfflineStatus";
import { SignOutButton } from "./SignOutButton";
import { ShellFrameContext } from "./shell-frame-context";
import { ThemeToggle } from "./ThemeToggle";
import styles from "./SiteShell.module.css";

export interface ShellViewer {
  readonly email: string | null;
  readonly displayName: string | null;
  readonly premium: boolean;
  /** Acesso às features beta (#1209); ausente mantém a navegação completa. */
  readonly beta?: boolean;
  /** Entradas só do admin (#1362), montadas no servidor. */
  readonly adminLinks?: readonly { readonly href: string; readonly label: string }[];
}

/** Links de área logada no shell público apontam para login com `next` (#1042). */
function protectedHref(href: string, signedIn: boolean): string {
  return signedIn ? href : `/login?next=${encodeURIComponent(href)}`;
}

const ICONS: Record<NavIcon, LucideIcon> = {
  home: House,
  play: Play,
  cards: Layers,
  decks: LibraryBig,
  you: User,
  stats: ChartColumn,
  leaderboard: Trophy,
  feedback: MessageSquare,
};

const FOOTER_COLUMNS = [
  {
    title: "Play",
    links: [
      { href: "/online", label: "Play online" },
      { href: "/play", label: "All play modes" },
      { href: "/practice?vs=bot", label: "Face the bot" },
      { href: "/practice?vs=hotseat", label: "Hot-seat" },
    ],
  },
  {
    title: "Library",
    links: [
      { href: "/cards", label: "Card library" },
      { href: "/feedback", label: "Feedback" },
    ],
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

function BrandMark() {
  return (
    <span className={styles.brandMark} aria-hidden="true">
      <svg viewBox="0 0 32 32" focusable="false">
        <path d="M16 2 29 16 16 30 3 16z" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <path d="M16 8.5 23 16l-7 7.5L9 16z" fill="currentColor" />
        <path d="M16 12.5 19 16l-3 3.5L13 16z" fill="var(--color-bg-deep)" />
      </svg>
    </span>
  );
}

function Brand({ compact = false }: { readonly compact?: boolean }) {
  return (
    <Link
      href="/"
      className={compact ? `${styles.brand} ${styles.brandCompact}` : styles.brand}
      aria-label="Riftbound Trainer home"
    >
      <BrandMark />
      <span className={styles.brandWord}>
        <b>RIFTBOUND</b>
        <i>Trainer · Archive</i>
      </span>
    </Link>
  );
}

function Sidebar({
  pathname,
  viewer,
}: {
  readonly pathname: string;
  readonly viewer: ShellViewer | null;
}) {
  const signedIn = viewer !== null;
  const betaAccess = viewer === null || viewer.beta !== false;
  const items = visibleNavItems(NAV_ITEMS, betaAccess);
  const cosmeticsActive = isActivePath(pathname, "/cosmetics");
  return (
    <aside className={styles.sidebar} aria-label="Workspace" data-testid="site-sidebar">
      <Brand />
      <div className={styles.sideActions}>
        <Link
          href={protectedHref("/online", signedIn)}
          className={`btn btn-outline ${styles.sideCta}`}
          data-testid="shell-play-online"
        >
          <Play aria-hidden="true" size={16} strokeWidth={2.2} />
          Play online
        </Link>
        <Link
          href={protectedHref("/decks/new", signedIn)}
          className={`btn btn-secondary ${styles.sideCta}`}
        >
          <Plus aria-hidden="true" size={16} strokeWidth={2.2} />
          Build a deck
        </Link>
      </div>
      <nav aria-label="Main" className={styles.sideNav}>
        <p className={styles.sideLabel}>Workspace</p>
        {items.map((item) => {
          const Icon = ICONS[item.icon];
          const active = isNavActive(pathname, item.href);
          return (
            <Link
              key={item.href}
              href={protectedHref(item.href, signedIn)}
              aria-current={active ? "page" : undefined}
              className={active ? `${styles.sideLink} ${styles.sideLinkActive}` : styles.sideLink}
            >
              <Icon aria-hidden="true" size={17} strokeWidth={1.8} />
              <span>{item.label}</span>
            </Link>
          );
        })}
        {viewer?.adminLinks?.map((link) => {
          const active = isActivePath(pathname, link.href);
          return (
            <Link
              key={link.href}
              href={link.href}
              aria-current={active ? "page" : undefined}
              className={active ? `${styles.sideLink} ${styles.sideLinkActive}` : styles.sideLink}
              data-testid="shell-admin-link"
            >
              <Eye aria-hidden="true" size={17} strokeWidth={1.8} />
              <span>{link.label}</span>
            </Link>
          );
        })}
      </nav>
      <div className={styles.sideFoot}>
        {COSMETICS_ENABLED ? (
          <Link
            href={protectedHref("/cosmetics", signedIn)}
            aria-current={cosmeticsActive ? "page" : undefined}
            className={
              cosmeticsActive ? `${styles.sideLink} ${styles.sideLinkActive}` : styles.sideLink
            }
            data-testid="shell-cosmetics"
          >
            <Palette aria-hidden="true" size={17} strokeWidth={1.8} />
            <span>Cosmetics</span>
          </Link>
        ) : null}
        {MUSIC_ENABLED ? (
          <div className={styles.sideMusic}>
            <MusicControl variant="menu" />
          </div>
        ) : null}
        {viewer ? (
          <>
            {/* O desktop entra em Account por aqui (DESIGN.md, #1311). */}
            <Link
              href="/account"
              className={`${styles.sideUser} ${styles.sideUserLink}`}
              aria-current={isActivePath(pathname, "/account") ? "page" : undefined}
              aria-label={`Account, ${viewer.displayName || viewer.email || "Player"}`}
              data-testid="shell-account"
            >
              <span className={styles.avatar} aria-hidden="true">
                <User size={16} strokeWidth={1.8} />
              </span>
              <span className={styles.sideUserText}>
                <b className={styles.sideUserName}>
                  {viewer.displayName || viewer.email || "Player"}
                  {viewer.premium ? (
                    <span className={styles.premiumBadge} data-testid="shell-premium-badge">
                      <Crown aria-hidden="true" size={11} strokeWidth={2} />
                      Premium
                    </span>
                  ) : null}
                </b>
                <span>{viewer.email ?? "Signed in"}</span>
              </span>
            </Link>
            <SignOutButton
              className={`btn btn-secondary ${styles.sideSignIn}`}
              testId="shell-sign-out"
            />
            <p className={styles.sideNote}>
              {COSMETICS_ENABLED
                ? "Decks, matches and cosmetics stay with this account."
                : "Decks and matches stay with this account."}
            </p>
          </>
        ) : (
          <>
            <div className={styles.sideUser}>
              <span className={styles.avatar} aria-hidden="true">
                <User size={16} strokeWidth={1.8} />
              </span>
              <span className={styles.sideUserText}>
                <b>Guest</b>
                <span>Not signed in</span>
              </span>
            </div>
            <Link href="/login" className={`btn btn-secondary ${styles.sideSignIn}`}>
              <LogIn aria-hidden="true" size={15} strokeWidth={1.8} />
              Sign in
            </Link>
            <p className={styles.sideNote}>Sign in to play, build decks and keep your progress.</p>
          </>
        )}
      </div>
    </aside>
  );
}

function TopBar({
  pathname,
  viewer,
}: {
  readonly pathname: string;
  readonly viewer: ShellViewer | null;
}) {
  const signedIn = viewer !== null;
  const section =
    viewer?.adminLinks?.find((link) => isActivePath(pathname, link.href))?.label ??
    sectionLabel(pathname);
  return (
    <header className={styles.topbar} data-testid="site-header">
      <div className={styles.topBrand}>
        <Brand compact />
      </div>
      <div className={styles.crumb}>
        <House aria-hidden="true" size={14} strokeWidth={1.8} />
        <span>Workspace</span>
        {section === "Workspace" ? null : (
          <>
            <ChevronRight aria-hidden="true" size={14} strokeWidth={1.8} />
            <b>{section}</b>
          </>
        )}
      </div>
      <div className={styles.topActions}>
        {viewer?.adminLinks?.map((link) => (
          <Link
            key={link.href}
            href={link.href}
            className={`${styles.topAccount} ${styles.topAdmin}`}
            aria-label={link.label}
            aria-current={isActivePath(pathname, link.href) ? "page" : undefined}
            data-testid="shell-admin-link-mobile"
          >
            <Eye aria-hidden="true" size={17} strokeWidth={1.8} />
          </Link>
        ))}
        {signedIn ? (
          <Link
            href="/account"
            className={styles.topAccount}
            aria-label="Account"
            data-testid="shell-account-mobile"
          >
            <User aria-hidden="true" size={17} strokeWidth={1.8} />
          </Link>
        ) : null}
        <Link
          href={protectedHref("/feedback", signedIn)}
          className={styles.topFeedback}
          aria-label="Feedback"
          data-testid="shell-feedback-mobile"
        >
          <MessageSquare aria-hidden="true" size={17} strokeWidth={1.8} />
        </Link>
      </div>
      <Link
        href={protectedHref("/cards", signedIn)}
        className={styles.topSearch}
        aria-label="Search the library"
      >
        <Search aria-hidden="true" size={15} strokeWidth={1.8} />
        <span>Search the library…</span>
      </Link>
    </header>
  );
}

function TabIcon({ icon }: { readonly icon: NavIcon }) {
  const Icon = ICONS[icon];
  return <Icon aria-hidden="true" size={20} strokeWidth={1.8} />;
}

function MobileTabBar({
  pathname,
  signedIn,
  betaAccess,
}: {
  readonly pathname: string;
  readonly signedIn: boolean;
  readonly betaAccess: boolean;
}) {
  const items = visibleNavItems(MOBILE_TAB_ITEMS, betaAccess);
  return (
    <nav
      aria-label="Primary"
      className={styles.tabBar}
      data-testid="mobile-tab-bar"
      style={{ "--tab-count": items.length } as CSSProperties}
    >
      {items.map((item) => {
        const active = isNavActive(pathname, item.href);
        const className = item.elevated
          ? [styles.tabLink, styles.tabPlay, active ? styles.tabLinkActive : ""]
              .filter(Boolean)
              .join(" ")
          : [styles.tabLink, active ? styles.tabLinkActive : ""].filter(Boolean).join(" ");
        return (
          <Link
            key={item.href}
            href={protectedHref(item.href, signedIn)}
            aria-current={active ? "page" : undefined}
            className={className}
          >
            {item.elevated ? (
              <span className={styles.tabPlayIcon}>
                <TabIcon icon={item.icon} />
              </span>
            ) : (
              <TabIcon icon={item.icon} />
            )}
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

function SiteFooter({ signedIn }: { readonly signedIn: boolean }) {
  return (
    <footer className={styles.footer} data-testid="site-footer">
      <div className={styles.footerInner}>
        <div className={styles.footerBrand}>
          <Brand compact />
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
                  <Link href={protectedHref(link.href, signedIn)} className={styles.footerLink}>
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
            Card data and art come from RiftHunt. Riftbound and all card art belong to Riot Games.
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
          href="https://rifthunt.com/"
          className={styles.footerLink}
          rel="noopener noreferrer"
          target="_blank"
        >
          Card art source
        </a>
      </div>
    </footer>
  );
}

/** A moldura do workspace: menu lateral, topo, rodapé e barra de abas. */
export function ShellFrame({
  children,
  pathname,
  viewer,
  offlineBanner,
}: {
  readonly children: ReactNode;
  readonly pathname: string;
  readonly viewer: ShellViewer;
  readonly offlineBanner: boolean;
}) {
  const betaAccess = viewer.beta !== false;

  return (
    <div className={styles.shell}>
      <a href="#main-content" className={styles.skipLink}>
        Skip to main content
      </a>
      <Sidebar pathname={pathname} viewer={viewer} />
      {MUSIC_ENABLED ? (
        <div className={styles.musicSlot}>
          <MusicPopover />
        </div>
      ) : null}
      <div className={styles.themeSlot}>
        <ThemeToggle />
      </div>
      <div className={styles.main}>
        <TopBar pathname={pathname} viewer={viewer} />
        {offlineBanner ? <OfflineStatusBanner /> : null}
        <PageUpdateNotice />
        <div id="main-content" className={styles.content} tabIndex={-1}>
          {children}
        </div>
        <SiteFooter signedIn />
      </div>
      <MobileTabBar pathname={pathname} signedIn betaAccess={betaAccess} />
    </div>
  );
}

export function SiteShell({
  children,
  viewer = null,
}: {
  readonly children: ReactNode;
  readonly viewer?: ShellViewer | null;
}) {
  const pathname = usePathname() ?? "/";
  // #1307: guests never get the workspace menu/shell, including 404 and errors.
  if (viewer === null) {
    return (
      <>
        <PageUpdateNotice />
        {children}
      </>
    );
  }
  // A sala já tem o próprio aviso de conexão.
  const frame = (content: ReactNode) => (
    <ShellFrame pathname={pathname} viewer={viewer} offlineBanner={false}>
      {content}
    </ShellFrame>
  );

  return (
    <ShellFrameContext.Provider value={frame}>
      {hidesSiteShell(pathname, true) ? (
        <>
          <PageUpdateNotice />
          {children}
        </>
      ) : (
        // #1301: a mesa do /play tem o próprio aviso offline, no lugar da escolha.
        // A mesa do Play (também em /online, #1302) tem o próprio aviso.
        <ShellFrame
          pathname={pathname}
          viewer={viewer}
          offlineBanner={pathname !== "/play" && pathname !== "/online"}
        >
          {children}
        </ShellFrame>
      )}
    </ShellFrameContext.Provider>
  );
}
