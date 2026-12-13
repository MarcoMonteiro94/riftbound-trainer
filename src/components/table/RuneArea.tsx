"use client";

import type { CSSProperties } from "react";
import type { PlayerView, RuneView } from "@/lib/sim/client";
import { DOMAINS } from "@/lib/sim/engine";
import { useLogHighlight } from "./highlight";
import styles from "./table.module.css";

const titleCase = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Runes at the Base (ready and exhausted) and the Rune Pool. */
export function RuneArea({ player }: { readonly player: PlayerView }) {
  const { runes, pool } = player;
  const ready = runes.filter((rune) => !rune.exhausted).length;
  const power = DOMAINS.filter((domain) => pool.power[domain] > 0).map(
    (domain) => `${pool.power[domain]} ${titleCase(domain)}`,
  );
  if (pool.universal > 0) power.push(`${pool.universal} Universal`);
  return (
    <section aria-label={`${player.title}: Runes`} className={`${styles.zone} ${styles.areaRunes}`}>
      <h3 className={styles.zoneLabel}>
        Runes
        <span className={styles.zoneCount}>
          {" "}
          · {ready} ready · {runes.length - ready} exhausted
        </span>
      </h3>
      {runes.length === 0 ? (
        <p className={styles.empty}>No runes</p>
      ) : (
        <ul className={styles.runes}>
          {runes.map((rune) => (
            <Rune key={rune.id} rune={rune} />
          ))}
        </ul>
      )}
      <p className={styles.pool} role="group" aria-label={`${player.title}: Rune Pool`}>
        <span>
          Energy <b>{pool.energy}</b>
        </span>
        <span>
          Power <b>{power.length > 0 ? power.join(", ") : 0}</b>
        </span>
      </p>
    </section>
  );
}

function Rune({ rune }: { readonly rune: RuneView }) {
  const highlight = useLogHighlight<HTMLSpanElement>(rune.id);
  return (
    <li>
      <span
        role="img"
        aria-label={rune.label}
        title={rune.label}
        className={`${styles.rune} ${rune.exhausted ? styles.runeExhausted : ""}`}
        style={
          {
            "--rune-tone": rune.domain
              ? `var(--color-domain-${rune.domain})`
              : "var(--color-fill-2)",
          } as CSSProperties
        }
        {...highlight}
      />
    </li>
  );
}
