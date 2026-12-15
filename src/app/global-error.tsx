"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import "./globals.css";
import styles from "@/components/states/states.module.css";

/** Root-layout failure: renders its own document with the same visual language. */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    console.error(error);
    heading.current?.focus({ preventScroll: true });
  }, [error]);
  return (
    <html lang="en">
      <body>
        <main className={styles.page} data-testid="global-error">
          <div className={`panel ${styles.card}`}>
            <p className="overline">Error</p>
            <h1 ref={heading} tabIndex={-1} className={styles.title}>
              Something went wrong
            </h1>
            <p className={styles.description}>
              The app couldn&apos;t load this screen. Try again, or go back to the home page.
            </p>
            <div className={styles.actions}>
              <button type="button" className="btn btn-primary" onClick={() => reset()}>
                Try again
              </button>
              <Link href="/" className="btn btn-secondary">
                Home
              </Link>
              <Link href="/play" className="btn btn-secondary">
                Play
              </Link>
            </div>
          </div>
        </main>
      </body>
    </html>
  );
}
