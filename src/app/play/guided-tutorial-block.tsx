"use client";

import { Route } from "lucide-react";
import Link from "next/link";
import { useSyncExternalStore } from "react";
import {
  subscribeTutorialStore,
  tutorialDone,
  tutorialProgressRaw,
} from "@/lib/sim/client/tutorial-store";
import styles from "./play.module.css";

export const GUIDED_TUTORIAL_HREF = "/tutorial";

type TutorialStatus = "new" | "inProgress" | "done";

function tutorialStatus(): TutorialStatus {
  if (tutorialProgressRaw() !== "") return "inProgress";
  return tutorialDone() ? "done" : "new";
}

const COPY: Record<TutorialStatus, { title: string; desc: string; cta: string }> = {
  new: {
    title: "Guided tutorial",
    desc: "A scripted match, one step at a time: channel Runes, play a unit to your Base, move to a Battlefield, fight a showdown with the chain, score and end your turn.",
    cta: "Start tutorial",
  },
  inProgress: {
    title: "Guided tutorial",
    desc: "Pick up the scripted match at the step where you left it.",
    cta: "Resume tutorial",
  },
  done: {
    title: "Guided tutorial",
    desc: "You finished the scripted match. Replay it from the first step any time.",
    cta: "Replay tutorial",
  },
};

/** The /play entry to the guided tutorial (#688), beside "First match with tips". */
export function GuidedTutorialBlock() {
  const status = useSyncExternalStore(subscribeTutorialStore, tutorialStatus, () => "new" as const);
  const copy = COPY[status];
  return (
    <section
      className={styles.tutorial}
      aria-labelledby="guided-tutorial-title"
      data-testid="guided-tutorial"
      data-status={status}
    >
      <div className={styles.tutorialCopy}>
        <p className={styles.overline}>First steps · Guided</p>
        <h2 id="guided-tutorial-title" className={styles.tutorialTitle}>
          {copy.title}
        </h2>
        <p className={styles.tutorialDesc}>{copy.desc}</p>
      </div>
      <Link
        href={GUIDED_TUTORIAL_HREF}
        className={`${styles.outline} ${styles.tutorialCta}`}
        data-testid="guided-tutorial-cta"
      >
        <Route aria-hidden="true" size={16} />
        {copy.cta}
      </Link>
    </section>
  );
}
