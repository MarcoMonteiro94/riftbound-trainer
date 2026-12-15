"use client";

import Link from "next/link";
import { useEffect, useRef, type ReactNode } from "react";
import styles from "./states.module.css";

export interface StateScreenProps {
  /** Small label above the title ("404", "Error"). */
  readonly eyebrow?: string;
  readonly title: string;
  readonly description: ReactNode;
  readonly testId?: string;
  /** Actions under the copy (StateLink / StateButton). */
  readonly children?: ReactNode;
  /** Move keyboard focus to the heading on mount (default true). */
  readonly focusHeading?: boolean;
}

/**
 * Shared frame for the 404 and error screens: a single card in the page
 * shell, with the heading focused so keyboard and screen-reader users land on
 * the explanation instead of the top of the document.
 */
export function StateScreen({
  eyebrow,
  title,
  description,
  testId,
  children,
  focusHeading = true,
}: StateScreenProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focusHeading) heading.current?.focus({ preventScroll: true });
  }, [focusHeading]);
  return (
    <main className={styles.page} data-testid={testId}>
      <div className={`panel ${styles.card}`}>
        {eyebrow && <p className="overline">{eyebrow}</p>}
        <h1 ref={heading} tabIndex={-1} className={styles.title}>
          {title}
        </h1>
        <p className={styles.description}>{description}</p>
        {children && <div className={styles.actions}>{children}</div>}
      </div>
    </main>
  );
}

export interface StateLinkProps {
  readonly href: string;
  readonly primary?: boolean;
  readonly children: ReactNode;
}

export function StateLink({ href, primary = false, children }: StateLinkProps) {
  return (
    <Link href={href} className={primary ? "btn btn-primary" : "btn btn-secondary"}>
      {children}
    </Link>
  );
}

export interface StateButtonProps {
  readonly primary?: boolean;
  readonly onClick: () => void;
  readonly children: ReactNode;
}

export function StateButton({ primary = false, onClick, children }: StateButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={primary ? "btn btn-primary" : "btn btn-secondary"}
    >
      {children}
    </button>
  );
}
