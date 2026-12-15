import type { Metadata } from "next";
import Link from "next/link";
import styles from "./login.module.css";

export const metadata: Metadata = { title: "Sign in · Riftbound Trainer" };

/**
 * Placeholder for the full-bleed sign-in screen (#264). It is honest about
 * accounts not being connected yet and keeps the guest route working.
 */
export default function LoginPage() {
  return (
    <main className={styles.screen}>
      <div className={styles.card}>
        <span className="overline">Access the archive</span>
        <h1>Sign in</h1>
        <p className={styles.lead}>
          Account sign-in isn&apos;t connected yet. You can play matches, build decks and browse the
          card library as a guest.
        </p>
        <div className={styles.actions}>
          <Link href="/play" className="btn btn-primary">
            Continue as guest
          </Link>
          <Link href="/" className="btn btn-secondary">
            Back to home
          </Link>
        </div>
      </div>
    </main>
  );
}
