"use client";

import { useContext, type CSSProperties } from "react";
import { spectatorSeatName, type PlayerView } from "@/lib/sim/client";
import { ViewCardButton } from "@/components/cards";
import { Card, CardList, previewOf } from "./Card";
import { Pile, PileTop, RevealPile } from "./Pile";
import { RuneArea } from "./RuneArea";
import { PlayFromZones } from "./PlayFromZones";
import { Zone } from "./Zone";
import { AbilityCard } from "./ability-interaction";
import { PickCard } from "./pick-interaction";
import styles from "./table.module.css";
import { PlayContext } from "./play-interaction";
import { seatPossessive, useSeatPlate } from "./player-names";
import { useOpponentName } from "./opponent-name";
import { DEFAULT_SEAT_COSMETICS, cardbackAssetUrl, playmatAssetUrl } from "@/lib/cosmetics";

/** Main Deck, Trash and (when it holds cards) Banishment: card piles with a count chip. */
function Piles({ player }: { readonly player: PlayerView }) {
  const { title, mainDeck, trash, banishment } = player;
  const flipped = !player.isViewer;
  const top = trash.at(-1);
  const banished = banishment.at(-1);
  return (
    <section aria-label={`${title}: Piles`} className={`${styles.zone} ${styles.areaPiles}`}>
      {mainDeck !== null ? (
        <RevealPile
          kind="main-deck"
          owner={title}
          zone="Main Deck"
          count={player.mainDeckCount}
          flipped={flipped}
          hint="Show the list, top first"
        >
          <ol aria-label={`${title}: Main Deck, top first`}>
            {mainDeck.map((card) => (
              <li key={card.id}>
                {/* #725: a revealed Main Deck card opens large too. */}
                <ViewCardButton card={previewOf(card)}>{card.name}</ViewCardButton>
              </li>
            ))}
          </ol>
        </RevealPile>
      ) : (
        <Pile
          kind="main-deck"
          owner={title}
          zone="Main Deck"
          count={player.mainDeckCount}
          flipped={flipped}
        />
      )}
      {top !== undefined ? (
        <RevealPile
          kind="trash"
          area="trash"
          owner={title}
          zone="Trash"
          count={trash.length}
          face={<PileTop card={top} />}
          flipped={flipped}
          hint="Show the cards"
        >
          <CardList cards={trash} label={`${title}: Trash`} strip />
        </RevealPile>
      ) : (
        <Pile kind="trash" owner={title} zone="Trash" count={0} flipped={flipped} />
      )}
      {player.banishmentCount > 0 ? (
        <Pile
          kind="banishment"
          owner={title}
          zone="Banishment"
          count={player.banishmentCount}
          face={banished ? <PileTop card={banished} /> : undefined}
          flipped={flipped}
        />
      ) : null}
    </section>
  );
}

/** One player's side: Base, Legend, Champion Zone, runes, piles and hand. */
export function PlayerArea({
  player,
  spectator = false,
  active = false,
  task,
}: {
  readonly player: PlayerView;
  readonly spectator?: boolean;
  /** Spotlight (#988): this side owns the current focus/priority/decision/turn. */
  readonly active?: boolean;
  /** Short task line for this seat's plate. */
  readonly task?: string;
}) {
  const opponentName = useOpponentName();
  const play = useContext(PlayContext);
  const base = { kind: "base", seat: player.seat } as const;
  // #1418: a Move may send an opponent's unit to its own Base ("Move here").
  const baseLocation =
    player.isViewer || (play?.playLabel !== undefined && play.canPlayAt(base)) ? base : undefined;
  const spectatorName = useSeatPlate(player.seat)?.name ?? spectatorSeatName(player.seat);
  const cosmetics = player.cosmetics ?? DEFAULT_SEAT_COSMETICS;
  const playmatLabel = spectator
    ? `${spectatorName === "You" ? "Your" : spectatorName} playmat`
    : player.isViewer
      ? "Your playmat"
      : `${opponentName} playmat`;
  const seatStyle = {
    "--playmat-dark": `url(${playmatAssetUrl(cosmetics.playmat, "dark")})`,
    "--playmat-light": `url(${playmatAssetUrl(cosmetics.playmat, "light")})`,
    "--cardback-tex": `url(${cardbackAssetUrl(cosmetics.cardback)})`,
  } as CSSProperties;
  const name = spectator ? spectatorName : player.isViewer ? "You" : opponentName;
  const possessive = seatPossessive(name);
  const whose = spectator ? possessive : player.isViewer ? "Your" : `${opponentName}'s`;
  const handLabel = spectator
    ? `${possessive} hand`
    : player.isViewer
      ? "Your hand"
      : `${opponentName}'s hand`;
  const handListLabel = spectator
    ? `Cards in ${possessive.replace("Your", "your")} hand`
    : player.isViewer
      ? "Cards in your hand"
      : opponentName === "Bot"
        ? "Cards in Bot's hand"
        : "Cards in the opponent's hand";
  const hand = (
    <Zone
      label={handLabel}
      area={player.isViewer ? "hand" : "opponent-hand"}
      count={player.hand.length}
      empty={player.hand.length === 0}
      className={player.isViewer ? styles.handZone : `${styles.handZone} ${styles.handOpponent}`}
    >
      <CardList
        cards={player.hand}
        size={player.isViewer ? "hand" : "board"}
        fan
        label={handListLabel}
        playable={spectator ? false : player.isViewer}
      />
      {spectator || player.isViewer ? null : (
        <b
          className={styles.handCount}
          aria-hidden="true"
          data-testid="opponent-hand-count"
          style={{ "--hand-n": player.hand.length } as CSSProperties}
        >
          {player.hand.length}
        </b>
      )}
    </Zone>
  );
  return (
    <section
      aria-label={player.title}
      className={`${styles.player} ${player.isViewer ? styles.playerYou : styles.playerOpponent}`}
      data-seat={player.seat}
      data-area={player.isViewer ? "you" : "opponent"}
      data-active={active ? "true" : "false"}
      data-task={task}
      data-testid={spectator ? `spectator-player-${player.seat}` : undefined}
      data-playmat={cosmetics.playmat}
      data-cardback={cosmetics.cardback}
      style={seatStyle}
    >
      <div className={styles.playerRow}>
        <RuneArea player={player} />
        <div className={styles.baseColumn}>
          <Zone
            location={baseLocation}
            label={
              spectator
                ? `${possessive} Base`
                : player.isViewer
                  ? "Your Base"
                  : `${opponentName}'s Base`
            }
            count={player.base.length}
            empty={player.base.length === 0}
            className={styles.baseBand}
          >
            <CardList
              cards={player.base}
              fan
              stack="group"
              forceWide={player.banishmentCount > 0}
            />
          </Zone>
          {spectator ? null : <PlayFromZones player={player} />}
        </div>
        <div className={styles.cornerRight}>
          <div className={styles.heroCards}>
            <Zone
              label="Legend"
              name={`${whose} Legend`}
              empty={player.legend === null}
              className={`${styles.areaLegend} ${styles.cornerZone}`}
            >
              {player.legend ? (
                <PickCard
                  card={player.legend}
                  otherwise={
                    <AbilityCard card={player.legend}>
                      <Card card={player.legend} />
                    </AbilityCard>
                  }
                >
                  <Card card={player.legend} />
                </PickCard>
              ) : null}
            </Zone>
            <Zone
              label="Champion Zone"
              name={`${whose} Champion Zone`}
              empty={player.champion.length === 0}
              className={`${styles.areaChampion} ${styles.cornerZone}`}
            >
              <CardList
                cards={player.champion}
                size="board"
                playable={player.isViewer && !spectator}
                fan
              />
            </Zone>
          </div>
          <Piles player={player} />
        </div>
      </div>
      <span
        className={styles.playmat}
        role="img"
        aria-label={playmatLabel}
        data-playmat={cosmetics.playmat}
      />
      {hand}
    </section>
  );
}
