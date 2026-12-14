import type { Metadata } from "next";
import Link from "next/link";
import styles from "./play.module.css";

export const metadata: Metadata = { title: "Play · Riftbound Trainer" };

const OPTIONS = [
  {
    href: "/practice?vs=bot",
    title: "Against the bot",
    description: "Practice a match at your pace against the computer opponent.",
  },
  {
    href: "/practice?vs=hotseat",
    title: "Hot-seat",
    description: "Play both sides locally on one screen and learn the flow of a full match.",
  },
] as const;

/** `/play`: choose how to start a match; the table itself lives at `/practice`. */
export default function PlayPage() {
  return (
    <main>
      <h1>Play</h1>
      <p className={styles.lead}>
        Matches run locally in your browser. Pick a mode to start a practice game.
      </p>
      <ul className={styles.options}>
        {OPTIONS.map((option) => (
          <li key={option.href}>
            <Link href={option.href} className={styles.option}>
              <span className={styles.optionTitle}>{option.title}</span>
              <span className={styles.optionText}>{option.description}</span>
            </Link>
          </li>
        ))}
      </ul>
      <p className={styles.note}>
        Want to bring your own list? <Link href="/decks">Build a deck</Link> first, then pick it in
        the practice table.
      </p>
    </main>
  );
}
