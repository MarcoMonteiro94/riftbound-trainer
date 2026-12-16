"use client";

import { useContext, type CSSProperties } from "react";
import type { PlayerView, RuneView } from "@/lib/sim/client";
import { DOMAINS, type ResourceRestriction } from "@/lib/sim/engine";
import { CardImage } from "@/components/cards";
import { useLogHighlight } from "./highlight";
import { RuneContext, type RuneAbility, type RuneInteraction } from "./rune-interaction";
import { PickTarget, usePick, useTargetMark } from "./pick-interaction";
import { Pile } from "./Pile";
import pileStyles from "./pile.module.css";
import styles from "./table.module.css";

const titleCase = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const POOL_NOTE = "The Rune Pool empties at the end of the Draw Phase and at the end of the turn.";

const RESTRICTION_LABELS: Readonly<Record<ResourceRestriction, string>> = {
  spells: "Spells only",
  gearOrGearAbilities: "Gear or gear abilities only",
  unitsOrUnitAbilities: "Units or unit abilities only",
  unitsOrGear: "Units or gear only",
  showdowns: "Showdowns only",
};

function RuneArt({ rune }: { readonly rune: RuneView }) {
  if (rune.imageUrl) {
    return (
      <CardImage
        src={rune.imageUrl}
        sizes="48px"
        frameClassName={styles.runeArt}
        fallback={<RuneFallback rune={rune} />}
      />
    );
  }
  return <RuneFallback rune={rune} />;
}

function RuneFallback({ rune }: { readonly rune: RuneView }) {
  const label = rune.domain ? titleCase(rune.domain).slice(0, 1) : "R";
  return <span className={styles.runeFallback}>{label}</span>;
}

/** The Rune Deck pile at the outer edge, then the runes at the Base (ready and exhausted) and the Rune Pool. */
export function RuneArea({ player }: { readonly player: PlayerView }) {
  const { runes, pool, runeDeckCard } = player;
  const interaction = useContext(RuneContext);
  const mine = player.isViewer ? interaction : null;
  // A choice of runes on the table (#533) takes the tap: no Exhaust or Recycle meanwhile.
  const pick = usePick();
  const ready = runes.filter((rune) => !rune.exhausted).length;
  const power = DOMAINS.filter((domain) => pool.power[domain] > 0).map(
    (domain) => `${pool.power[domain]} ${titleCase(domain)}`,
  );
  if (pool.universal > 0) power.push(`${pool.universal} Universal`);
  const restricted = (pool.restricted ?? []).some(
    (entry) =>
      entry.energy > 0 ||
      entry.universal > 0 ||
      DOMAINS.some((domain) => (entry.power[domain] ?? 0) > 0),
  );
  // Energy/Power shows only while there is something in the pool or a payment is being chosen.
  const poolShown =
    pool.energy > 0 || power.length > 0 || restricted || (mine?.picked ?? null) !== null;
  return (
    <section aria-label={`${player.title}: Runes`} className={`${styles.zone} ${styles.areaRunes}`}>
      <Pile
        kind="rune-deck"
        owner={player.title}
        zone="Rune Deck"
        count={player.runeDeckCount}
        flipped={!player.isViewer}
        face={
          runeDeckCard ? (
            <CardImage
              src={runeDeckCard.imageUrl}
              sizes="84px"
              frameClassName={pileStyles.art}
              fallback={<span className={styles.runeFallback}>R</span>}
            />
          ) : undefined
        }
      />
      <h3 className={styles.zoneLabel}>
        Runes
        <span className={styles.zoneCount}>
          {" "}
          · {ready} ready · {runes.length - ready} exhausted
        </span>
      </h3>
      <div className={styles.runeRow}>
        {runes.length === 0 ? (
          <p className={styles.empty}>No runes</p>
        ) : (
          <ul
            className={styles.runes}
            style={
              {
                "--rune-count": Math.max(runes.length, 1),
                "--exhausted-count": runes.filter((rune) => rune.exhausted).length,
              } as CSSProperties
            }
          >
            {runes.map((rune) => (
              <li
                key={rune.id}
                data-rune-id={rune.id}
                data-exhausted={rune.exhausted || undefined}
                className={mine ? styles.runeSlot : undefined}
              >
                {pick?.eligible.has(rune.id) ? (
                  <PickTarget
                    id={rune.id}
                    label={rune.label}
                    className={styles.runeButton}
                    otherwise={null}
                  >
                    <RuneDot rune={rune} />
                  </PickTarget>
                ) : pick === null &&
                  mine &&
                  (mine.canActivate(rune.id, "exhaust") ||
                    (mine.picked !== null && mine.canActivate(rune.id, "recycle"))) ? (
                  <>
                    {mine.canActivate(rune.id, "exhaust") ? (
                      <RuneButton rune={rune} ability="exhaust" interaction={mine} />
                    ) : null}
                    {mine.picked !== null && mine.canActivate(rune.id, "recycle") ? (
                      <RuneButton rune={rune} ability="recycle" interaction={mine} />
                    ) : null}
                  </>
                ) : (
                  <RuneDot rune={rune} />
                )}
              </li>
            ))}
          </ul>
        )}
        <p
          className={poolShown ? styles.pool : styles.srOnly}
          role="group"
          aria-label={`${player.title}: Rune Pool`}
          title={POOL_NOTE}
          data-shown={poolShown}
        >
          <span>
            Energy <b>{pool.energy}</b>
          </span>
          <span>
            Power <b>{power.length > 0 ? power.join(", ") : 0}</b>
          </span>
          {(pool.restricted ?? []).map((entry, index) => {
            const amounts: string[] = [];
            if (entry.energy > 0) amounts.push(`Energy ${entry.energy}`);
            for (const domain of DOMAINS) {
              const count = entry.power[domain] ?? 0;
              if (count > 0) amounts.push(`${count} ${titleCase(domain)}`);
            }
            if (entry.universal > 0) amounts.push(`${entry.universal} Universal`);
            if (amounts.length === 0) return null;
            return (
              <span key={`${entry.only}-${index}`} data-restricted={entry.only}>
                {RESTRICTION_LABELS[entry.only]}: <b>{amounts.join(", ")}</b>
              </span>
            );
          })}
        </p>
      </div>
    </section>
  );
}

function RuneDot({ rune }: { readonly rune: RuneView }) {
  const highlight = useLogHighlight<HTMLSpanElement>(rune.id);
  const mark = useTargetMark(rune.id);
  return (
    <span
      data-card-id={rune.id}
      data-target={mark}
      role="img"
      aria-label={rune.label}
      title={rune.label}
      className={`${styles.rune} ${rune.exhausted ? styles.runeExhausted : styles.runeReady}`}
      style={
        {
          "--rune-tone": rune.domain ? `var(--color-domain-${rune.domain})` : "var(--color-fill-2)",
        } as CSSProperties
      }
      {...highlight}
    >
      <RuneArt rune={rune} />
    </span>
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
        <RuneDot rune={rune} />
      ) : (
        <span className={styles.recycleLabel}>Recycle</span>
      )}
    </button>
  );
}
