import { ArrowLeft, BadgeCheck, Crown, Eye, History, Mail, User } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { InviteSection } from "@/app/account/invite-section";
import { SignOutButton } from "@/components/shell/SignOutButton";
import type { InviteListItem } from "@/lib/auth/invites";
import { COSMETICS_ENABLED } from "@/lib/cosmetics";
import styles from "./account.module.css";

export interface AccountScreenProps {
  readonly email: string | null;
  readonly displayName: string | null;
  readonly premium: boolean;
  /** Mostra o link de Stats & match history (contas beta, #1209). */
  readonly showStatsLink?: boolean;
  /** Admin (`ADMIN_EMAILS`): vê a seção de convites (#1320). */
  readonly admin?: boolean;
  /** Entradas só do admin (#1362), montadas no servidor. */
  readonly adminLinks?: readonly { readonly href: string; readonly label: string }[];
  /** `SUPABASE_SECRET_KEY` + URL presentes no servidor. */
  readonly invitesConfigured?: boolean;
  /** Convites já carregados no servidor (status derivado no instante da página). */
  readonly initialInvites?: readonly InviteListItem[];
  /** Offline pack do navegador (#1301). */
  readonly offlinePack?: ReactNode;
}

/** `/login` para quem já está logado: conta, badge Premium e Sign out. */
export function AccountScreen({
  email,
  displayName,
  premium,
  showStatsLink = true,
  admin = false,
  adminLinks = [],
  invitesConfigured = false,
  initialInvites = [],
  offlinePack,
}: AccountScreenProps) {
  const name = displayName?.trim() || email?.split("@")[0] || "Player";
  return (
    <main
      className={admin ? `${styles.page} ${styles.pageAdmin}` : styles.page}
      data-testid="account-screen"
      data-admin={admin ? "true" : undefined}
    >
      <div className={styles.accountColumn}>
        <aside className={styles.art} aria-label="About the archive">
          <div className={styles.artCopy}>
            <span className={styles.overline}>Your archive</span>
            <p className={styles.artTitle}>Your account is signed in.</p>
            <p className={styles.artText}>
              {COSMETICS_ENABLED
                ? "Your decks, matches and cosmetics stay with this account on every device."
                : "Your decks and matches stay with this account on every device."}
            </p>
          </div>
        </aside>
        <section
          className={styles.formPanel}
          aria-labelledby="account-title"
          data-testid="account-card"
        >
          <div className={styles.top}>
            <Link href="/" className={styles.back} data-testid="account-back">
              <ArrowLeft aria-hidden="true" size={14} strokeWidth={1.8} />
              Back to home
            </Link>
          </div>
          <div className={styles.box}>
            <span className={styles.overline}>Account</span>
            <h1 id="account-title" className={styles.title}>
              {name}
            </h1>
            <p className={styles.lead}>
              <Mail aria-hidden="true" size={14} strokeWidth={1.8} /> {email ?? "No email on file"}
              {premium ? (
                <span className={styles.accountBadge} data-testid="account-premium-badge">
                  <Crown aria-hidden="true" size={13} strokeWidth={1.9} />
                  Premium
                </span>
              ) : (
                <span className={styles.accountChip} data-testid="account-free-badge">
                  <BadgeCheck aria-hidden="true" size={13} strokeWidth={1.9} />
                  Free account
                </span>
              )}
            </p>
            <div className={styles.accountActions}>
              <SignOutButton
                className={admin ? styles.switchAction : styles.primaryButton}
                testId="account-sign-out"
                redirectTo="/"
              />
              <Link href="/play" className={styles.switchAction} data-testid="account-continue">
                <User aria-hidden="true" size={14} strokeWidth={1.8} />
                Continue playing
              </Link>
              {showStatsLink ? (
                <Link href="/you" className={styles.switchAction} data-testid="account-you">
                  <History aria-hidden="true" size={14} strokeWidth={1.8} />
                  Stats &amp; match history
                </Link>
              ) : null}
              {adminLinks.map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  className={styles.switchAction}
                  data-testid="account-admin-link"
                >
                  <Eye aria-hidden="true" size={14} strokeWidth={1.8} />
                  {link.label}
                </Link>
              ))}
              {COSMETICS_ENABLED ? (
                <Link
                  href="/cosmetics"
                  className={styles.switchAction}
                  data-testid="account-cosmetics"
                >
                  <Crown aria-hidden="true" size={14} strokeWidth={1.8} />
                  Cosmetics
                </Link>
              ) : null}
            </div>
          </div>
        </section>
        {offlinePack ? <div className={styles.offlineWrap}>{offlinePack}</div> : null}
      </div>
      {admin ? (
        <div className={styles.inviteWrap}>
          <InviteSection configured={invitesConfigured} initialInvites={initialInvites} />
        </div>
      ) : null}
    </main>
  );
}
