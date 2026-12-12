"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { MatchProvider } from "@/lib/sim/client/react";
import { MatchTable } from "./match-table";
import {
  createPracticeController,
  parsePracticeParams,
  randomSeed,
  type PracticeSetup,
} from "./practice-params";
import styles from "./practice.module.css";

/** Reads the query string and mounts the match it names. */
export function PracticeMatch() {
  const searchParams = useSearchParams();
  const params = useMemo(() => parsePracticeParams(searchParams), [searchParams]);

  if (params.kind === "missing-seed") return <PickSeed />;
  if (params.kind === "invalid") return <InvalidSetup reason={params.reason} />;
  // One match per setup: a new seed or scenario remounts the table with a new
  // controller; anything else (a hash change, a re-render) keeps the match.
  const key = params.kind === "seed" ? `seed:${params.seed}` : `scenario:${params.id}`;
  return <PracticeTable key={key} setup={params} />;
}

function PracticeTable({ setup }: { setup: PracticeSetup }) {
  // State, not a memo: the controller holds the match and must not be dropped.
  const [controller] = useState(() => createPracticeController(setup));
  const label = setup.kind === "seed" ? `Seed ${setup.seed}` : `Scenario ${setup.id}`;
  return (
    <MatchProvider controller={controller}>
      <MatchTable sourceLabel={label} />
    </MatchProvider>
  );
}

/**
 * A match started without a seed gets a random one, written into the URL so
 * a reload or a shared link replays the same match.
 */
function PickSeed() {
  const router = useRouter();
  useEffect(() => {
    router.replace(`/practice?seed=${randomSeed()}`);
  }, [router]);
  return <PracticeLoading />;
}

/** Holds the page while the match is set up. */
export function PracticeLoading() {
  return (
    <main className={styles.message} aria-busy="true">
      <p className={styles.muted}>Setting up the table…</p>
    </main>
  );
}

function InvalidSetup({ reason }: { reason: string }) {
  return (
    <main className={styles.message}>
      <h1 className={styles.title}>Can&apos;t start this match</h1>
      <p role="alert">{reason}</p>
      <div className={styles.actions}>
        <Link href="/practice" className={styles.primary}>
          New practice match
        </Link>
        <Link href="/" className={styles.secondary}>
          Home
        </Link>
      </div>
    </main>
  );
}
