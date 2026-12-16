import type { PlayerView } from "@/lib/sim/client";
import { Card, CardList } from "./Card";
import { RuneArea } from "./RuneArea";
import { PlayFromZones } from "./PlayFromZones";
import { Zone } from "./Zone";
import { UnplayableSummary } from "./play-interaction";
import styles from "./table.module.css";

function Piles({ player }: { readonly player: PlayerView }) {
  const piles = [
    ["Main Deck", player.mainDeckCount],
    ["Trash", player.trash.length],
    ["Banishment", player.banishmentCount],
  ] as const;
  const top = player.trash.at(-1);
  return (
    <section
      aria-label={`${player.title}: Piles`}
      className={`${styles.zone} ${styles.pilesZone} ${styles.areaPiles}`}
    >
      <dl className={styles.piles}>
        {piles.map(([name, count]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{count}</dd>
          </div>
        ))}
      </dl>
      {top !== undefined ? (
        <details className={styles.deckReveal} data-area="trash">
          <summary>Trash ({player.trash.length})</summary>
          <CardList cards={player.trash} label={`${player.title}: Trash`} strip />
        </details>
      ) : null}
      {player.mainDeck !== null ? (
        <details className={styles.deckReveal}>
          <summary>Main Deck, top first</summary>
          <ol aria-label={`${player.title}: Main Deck, top first`}>
            {player.mainDeck.map((card) => (
              <li key={card.id}>{card.name}</li>
            ))}
          </ol>
        </details>
      ) : null}
    </section>
  );
}

/** One player's side: hand, Base, Legend, Champion Zone, runes and piles. */
export function PlayerArea({ player }: { readonly player: PlayerView }) {
  const whose = player.isViewer ? "Your" : "Opponent's";
  const hand = (
    <Zone
      label={player.isViewer ? "Your hand" : "Opponent's hand"}
      area={player.isViewer ? "hand" : undefined}
      count={player.hand.length}
      empty={player.hand.length === 0}
      className={`${styles.handZone} ${player.isViewer ? styles.handYou : styles.handOpponent}`}
    >
      {player.isViewer ? <UnplayableSummary cards={player.hand} /> : null}
      <CardList
        cards={player.hand}
        size={player.isViewer ? "hand" : "board"}
        fan
        label={player.isViewer ? "Cards in your hand" : "Cards in the opponent's hand"}
      />
    </Zone>
  );
  return (
    <section
      aria-label={player.title}
      className={`${styles.player} ${player.isViewer ? styles.playerYou : styles.playerOpponent}`}
      data-seat={player.seat}
      data-area={player.isViewer ? "you" : "opponent"}
    >
      {!player.isViewer ? hand : null}
      <div className={styles.playerRow}>
        <div className={styles.cornerSide}>
          <Zone
            label="Legend"
            name={`${whose} Legend`}
            empty={player.legend === null}
            className={`${styles.areaLegend} ${styles.cornerZone}`}
          >
            {player.legend ? <Card card={player.legend} /> : null}
          </Zone>
          <Zone
            label="Champion Zone"
            name={`${whose} Champion Zone`}
            empty={player.champion.length === 0}
            className={`${styles.areaChampion} ${styles.cornerZone}`}
          >
            {player.isViewer ? <UnplayableSummary cards={player.champion} counts={false} /> : null}
            <CardList cards={player.champion} size="board" playable={player.isViewer} fan />
          </Zone>
        </div>
        <div className={styles.baseColumn}>
          <Zone
            location={player.isViewer ? { kind: "base", seat: player.seat } : undefined}
            label={player.isViewer ? "Your Base" : "Opponent's Base"}
            count={player.base.length}
            hint={
              player.isViewer
                ? "Played here first. Ready units move to a battlefield."
                : "Played here first. Units move out to a battlefield."
            }
            empty={player.base.length === 0}
            grow
            className={`${styles.areaBase} ${styles.baseBand}`}
          >
            <CardList cards={player.base} fan />
          </Zone>
          <Piles player={player} />
          <PlayFromZones player={player} />
        </div>
        <div className={styles.cornerSide}>
          <RuneArea player={player} />
        </div>
      </div>
      {player.isViewer ? hand : null}
    </section>
  );
}
