import Link from "next/link";
import styles from "./page.module.css";

export default function HomePage() {
  return (
    <main>
      <h1>Riftbound Trainer</h1>
      <p>A fan-made simulator and trainer for the Riftbound card game.</p>
      <Link href="/practice" className={styles.cta}>
        Practice match
      </Link>
    </main>
  );
}
