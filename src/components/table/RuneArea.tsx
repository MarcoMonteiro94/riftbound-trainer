"use client";

import { useContext, type CSSProperties } from "react";
import type { PlayerView, RuneView } from "@/lib/sim/client";
import { DOMAINS } from "@/lib/sim/engine";
import { useLogHighlight } from "./highlight";
import { RuneContext, type RuneAbility, type RuneInteraction } from "./rune-interaction";
import styles from "./table.module.css";

const titleCase = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Runes at the Base (ready and exhausted) and the Rune Pool. */
export function RuneArea({ player }: { readonly player: PlayerView }) {
  const { runes, pool } = player;
  const interaction = useContext(RuneContext);
  const mine = player.isViewer ? interaction : null;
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
            <li key={rune.id} data-rune-id={rune.id} className={mine ? styles.runeSlot : undefined}>
              {mine &&
              (mine.canActivate(rune.id, "exhaust") || mine.canActivate(rune.id, "recycle")) ? (
                <>
                  <RuneButton rune={rune} ability="exhaust" interaction={mine} />
                  <RuneButton rune={rune} ability="recycle" interaction={mine} />
                </>
              ) : (
                <RuneDot rune={rune} />
              )}
            </li>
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
      {mine ? (
        <p className={styles.poolNote}>
          The Rune Pool empties at the end of the Draw Phase and at the end of the turn.
        </p>
      ) : null}
    </section>
  );
}

function RuneDot({ rune }: { readonly rune: RuneView }) {
  const highlight = useLogHighlight<HTMLSpanElement>(rune.id);
  return (
    <span
      role="img"
      aria-label={rune.label}
      title={rune.label}
      className={`${styles.rune} ${rune.exhausted ? styles.runeExhausted : ""}`}
      style={
        {
          "--rune-tone": rune.domain ? `var(--color-domain-${rune.domain})` : "var(--color-fill-2)",
        } as CSSProperties
      }
      {...highlight}
    />
  );
}

/** Exhaust (Energy) or Recycle (Power): a toggle while choosing a payment, an action otherwise. */
function RuneButton({
  rune,
  ability,
  interaction,
}: {
  readonly rune: RuneView;
  readonly ability: RuneAbility;
  readonly interaction: RuneInteraction;
}) {
  const { picked } = interaction;
  const verb = ability === "exhaust" ? "Exhaust" : "Recycle";
  const available = interaction.canActivate(rune.id, ability);
  const pressed = picked?.some((p) => p.runeId === rune.id && p.ability === ability);
  const domain = rune.domain ? titleCase(rune.domain) : "Rune";
  return (
    <button
      type="button"
      className={styles.runeButton}
      aria-label={`${verb} ${rune.label}`}
      aria-pressed={picked ? pressed : undefined}
      title={ability === "exhaust" ? "Exhaust: add 1 Energy" : "Recycle: add 1 Power"}
      disabled={!available}
      onClick={() =>
        picked ? interaction.toggle(rune.id, ability) : interaction.activate(rune.id, ability)
      }
    >
      {ability === "exhaust" ? (
        <>
          <RuneDot rune={rune} />
          <span>{domain}</span>
        </>
      ) : (
        <span>Recycle</span>
      )}
    </button>
  );
}
