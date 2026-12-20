import {
  ArrowRight,
  Bot,
  Check,
  ChevronRight,
  Info,
  Layers,
  LibraryBig,
  Search,
  Users,
} from "lucide-react";
import Link from "next/link";
import { CardImage, DomainGlyph } from "@/components/cards";
import { getCardCatalog, STARTER_DECKS, type CatalogCard } from "@/lib/sim/cards";
import { getViewer } from "@/lib/auth/profile";
import { DOMAINS } from "@/lib/sim/engine";
import { SpotlightText } from "./spotlight-text";
import styles from "./page.module.css";
import {
  archiveFeatured,
  deckCurve,
  deckPreviewRows,
  landingStats,
  libraryPreview,
  spotlightForToday,
  starterPracticeHref,
  starterShowcases,
} from "./landing-model";

// The "Card of the day" rotates by UTC day, so the route renders per request.
export const dynamic = "force-dynamic";

function formatMight(card: CatalogCard): string {
  return card.might === null ? "" : ` · Might ${card.might}`;
}

function CardArt({
  card,
  sizes,
  frameClassName,
  alt = "",
}: {
  readonly card: CatalogCard;
  readonly sizes: string;
  readonly frameClassName?: string;
  readonly alt?: string;
}) {
  return (
    <CardImage
      src={card.imageUrl}
      alt={alt}
      sizes={sizes}
      frameClassName={frameClassName}
      fallback={<span className={styles.artFallback}>{card.name}</span>}
    />
  );
}

export default async function HomePage() {
  const signedIn = (await getViewer()) !== null;
  const protectedHref = (href: string): string =>
    signedIn ? href : `/login?next=${encodeURIComponent(href)}`;
  const catalog = getCardCatalog();
  const stats = landingStats(catalog);
  const starters = starterShowcases();
  const featured = archiveFeatured();
  const library = libraryPreview();
  const heroFan = featured.slice(0, 5);
  const spotlight = spotlightForToday();
  const annie = STARTER_DECKS[0]!;
  const curve = deckCurve(annie);
  const curveMax = Math.max(1, ...curve);
  const deckRows = deckPreviewRows(annie);
  const spotlightMeta = [
    spotlight.type.charAt(0).toUpperCase() + spotlight.type.slice(1),
    spotlight.energyCost === null ? null : `${spotlight.energyCost} Energy`,
    spotlight.might === null ? null : `${spotlight.might} Might`,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <main className={styles.page} data-testid="landing">
      <section className={styles.hero} data-testid="landing-hero" aria-labelledby="landing-title">
        <div className={styles.heroCopy} data-testid="landing-hero-copy">
          <p className={styles.kicker}>
            <span className={styles.domains} aria-hidden="true">
              {DOMAINS.map((domain) => (
                <span key={domain} className={styles.domainIcon}>
                  <DomainGlyph domain={domain} />
                </span>
              ))}
            </span>
            <span className="overline" data-testid="landing-overline">
              Riftbound TCG · Trainer &amp; Archive
            </span>
          </p>
          <h1 id="landing-title" className={styles.title}>
            <span className={styles.srOnly}>Riftbound Trainer</span>
            <span className={styles.titleLine}>Study every card.</span>
            <span className={styles.titleLine}>Build the deck.</span>
            <span className={styles.titleAccent}>Take the board.</span>
          </h1>
          <p className={styles.lead} data-testid="landing-lead">
            Riftbound Trainer is a free, fan-made simulator for the Riftbound TCG. Search all{" "}
            {stats.cards} cards, build 40-card decks, and play 1v1 online or against the bot — on
            desktop and phone.
          </p>
          <form className={styles.search} role="search" action="/cards" method="get">
            <label htmlFor="landing-search" className={styles.srOnly}>
              Search cards
            </label>
            <span className={styles.searchField}>
              <Search
                className={styles.searchIcon}
                size={18}
                strokeWidth={1.8}
                aria-hidden="true"
              />
              <input
                id="landing-search"
                type="search"
                name="q"
                className={`input ${styles.searchInput}`}
                placeholder={`Search ${stats.cards} cards…`}
                autoComplete="off"
              />
            </span>
            <button type="submit" className="btn btn-icon">
              <Search size={18} strokeWidth={1.8} aria-hidden="true" />
              <span className={styles.srOnly}>Search cards</span>
            </button>
          </form>
          <div className={styles.heroCta}>
            <Link
              href={protectedHref("/online")}
              className="btn btn-primary"
              data-testid="landing-primary-cta"
            >
              <Users size={16} strokeWidth={1.9} aria-hidden="true" />
              Play online
            </Link>
            <Link
              href={protectedHref("/cards")}
              className="btn btn-secondary"
              data-testid="landing-secondary-cta"
            >
              <LibraryBig size={16} strokeWidth={1.8} aria-hidden="true" />
              Browse cards
            </Link>
          </div>
          <dl className={styles.stats} aria-label="Archive totals">
            <div className={styles.stat}>
              <dt>cards indexed</dt>
              <dd>{stats.cards}</dd>
            </div>
            <div className={styles.stat}>
              <dt>starter decks</dt>
              <dd>{stats.starters}</dd>
            </div>
            <div className={styles.stat}>
              <dt>domains</dt>
              <dd>{stats.domains}</dd>
            </div>
          </dl>
        </div>

        <div className={styles.heroSide} data-testid="landing-hero-side">
          <div className={styles.fan} data-testid="landing-hero-fan">
            {heroFan.map((card) => (
              <figure
                key={card.name}
                className={styles.fanCard}
                data-testid="landing-hero-fan-card"
                data-card-name={card.name}
              >
                <CardArt
                  card={card}
                  sizes="(max-width: 720px) 130px, 170px"
                  frameClassName={styles.fanFrame}
                />
                <figcaption className={styles.srOnly}>{card.name}</figcaption>
              </figure>
            ))}
          </div>

          <div className={`panel ${styles.panel}`}>
            <div className="panel-header">
              <div>
                <p className="overline">Starting point</p>
                <h2 className="panel-title">Starter decks</h2>
              </div>
              <span className="chip chip-ok">
                <Check size={12} strokeWidth={2.2} aria-hidden="true" />
                Valid
              </span>
            </div>
            <ul className={styles.starterList}>
              {starters.map((starter) => (
                <li key={starter.id}>
                  <Link
                    href={protectedHref(starterPracticeHref(starter.id))}
                    className={styles.starter}
                    data-testid="landing-starter"
                    data-starter={starter.id}
                  >
                    <span className={styles.starterCover} aria-hidden="true">
                      {starter.covers.map((card) => (
                        <span key={card.name} className={styles.coverCard}>
                          <CardArt card={card} sizes="72px" frameClassName={styles.coverFrame} />
                        </span>
                      ))}
                    </span>
                    <span className={styles.starterText}>
                      <span className={styles.starterName}>{starter.name}</span>
                      <span className={styles.starterMeta}>
                        <span className={styles.domains} aria-hidden="true">
                          {starter.domains.map((domain) => (
                            <span key={domain} className={styles.domainIcon}>
                              <DomainGlyph domain={domain} />
                            </span>
                          ))}
                        </span>
                        {starter.domains
                          .map((d) => d.charAt(0).toUpperCase() + d.slice(1))
                          .join(" / ")}{" "}
                        · {starter.mainCount} main · {starter.runeCount} runes ·{" "}
                        {starter.battlefieldCount} battlefields
                      </span>
                    </span>
                    <span className={styles.starterGo} aria-hidden="true">
                      <ChevronRight size={16} strokeWidth={1.9} />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
            <div className={styles.starterFoot}>
              <span>Two complete recipes, ready to play</span>
              <Link href={protectedHref("/decks")} className={styles.link}>
                All decks
                <ArrowRight size={14} strokeWidth={1.9} aria-hidden="true" />
              </Link>
            </div>
          </div>

          <p className={styles.tip}>
            <Info className={styles.tipIcon} size={16} strokeWidth={1.8} aria-hidden="true" />
            <span>
              <strong>No download needed to play online.</strong> Find a 1v1 match, or pick a
              starter deck to practice against the bot.
            </span>
          </p>
        </div>
      </section>

      <section className={styles.bands} aria-labelledby="workspace-title">
        <div className={styles.sectHead}>
          <div>
            <p className="overline">The workspace</p>
            <h2 id="workspace-title" className={styles.sectTitle}>
              One tool for the whole match, from lookup to final turn
            </h2>
          </div>
          <span className="chip chip-muted">Fan-made · not affiliated with Riot Games</span>
        </div>

        <article className={styles.band}>
          <div className={styles.bandText}>
            <p className="overline">01 — Library</p>
            <h2 className={styles.bandTitle}>All {stats.cards} cards, one search away.</h2>
            <p data-testid="landing-band-text">
              Filter by domain, type, energy cost and set. Every card shows its real art, rules text
              and stats, with a large preview on hover or long press and a dense grid built for
              comparing.
            </p>
            <Link href={protectedHref("/cards")} className={styles.link}>
              Browse the library
              <ArrowRight size={14} strokeWidth={1.9} aria-hidden="true" />
            </Link>
          </div>
          <div className={styles.bandViz} aria-hidden="true">
            <div className={styles.viz}>
              <div className={styles.vizBar}>
                <span className={styles.vizField}>
                  <Search size={15} strokeWidth={1.8} aria-hidden="true" />
                  Search {stats.cards} cards…
                </span>
                <span className={styles.domChip}>
                  <span className={styles.domainIcon}>
                    <DomainGlyph domain="fury" />
                  </span>
                  Fury
                </span>
              </div>
              <div className={styles.vizCards}>
                {library.map((card, index) => (
                  <span
                    key={card.name}
                    className={
                      index === 1 ? `${styles.vizCard} ${styles.vizCardSelected}` : styles.vizCard
                    }
                  >
                    <CardArt
                      card={card}
                      sizes="(max-width: 720px) 22vw, 130px"
                      frameClassName={styles.vizFrame}
                    />
                  </span>
                ))}
              </div>
            </div>
          </div>
        </article>

        <article className={styles.band}>
          <div className={styles.bandText}>
            <p className="overline">02 — Deck builder</p>
            <h2 className={styles.bandTitle}>Build a legal deck in minutes.</h2>
            <p data-testid="landing-band-text">
              Catalog on one side, deck on the other. Copy limits, domain identity, slot counters
              and the energy curve update as you add cards, and the starter recipes are one click
              away.
            </p>
            <Link href={protectedHref("/decks/new")} className={styles.link}>
              Open the deck builder
              <ArrowRight size={14} strokeWidth={1.9} aria-hidden="true" />
            </Link>
          </div>
          <div className={styles.bandViz} aria-hidden="true">
            <div className={`${styles.viz} ${styles.vizDeck}`}>
              <div className={styles.deckBox}>
                <div className={styles.counters}>
                  <span>
                    <b>40</b>/40 <i>Main</i>
                  </span>
                  <span>
                    <b>12</b>/12 <i>Runes</i>
                  </span>
                  <span>
                    <b>3</b>/3 <i>Fields</i>
                  </span>
                </div>
                <div className={styles.curve}>
                  {curve.map((count, cost) => (
                    <span key={cost} className={styles.curveCol}>
                      <span className={styles.curveCount}>{count || ""}</span>
                      <span className={styles.curveTrack}>
                        <i
                          className={
                            count === curveMax
                              ? `${styles.curveBar} ${styles.curvePeak}`
                              : styles.curveBar
                          }
                          style={{ height: `${Math.max(6, (count / curveMax) * 100)}%` }}
                        />
                      </span>
                      <span className={styles.curveCost}>{cost === 7 ? "7+" : cost}</span>
                    </span>
                  ))}
                </div>
              </div>
              <div className={styles.deckRows}>
                {deckRows.map((row) => (
                  <div key={row.name} className={styles.deckRow}>
                    <span className={styles.deckRowArt}>
                      <CardArt card={row.card} sizes="24px" frameClassName={styles.deckRowFrame} />
                    </span>
                    <b>{row.name}</b>
                    <span className={styles.deckRowCount}>×{row.count}</span>
                    <span className={styles.deckRowCost}>{row.card.energyCost ?? "–"}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </article>

        <article className={`${styles.band} ${styles.bandLast}`}>
          <div className={styles.bandText}>
            <p className="overline">03 — Play online</p>
            <h2 className={styles.bandTitle}>Find a match online, or practice solo.</h2>
            <p data-testid="landing-band-text">
              Play live 1v1 in the Match Finder: Casual or Ranked queue, private rooms and
              spectating. Play vs Bot and hot-seat keep the full rules engine, undo and a live turn
              log beside the board.
            </p>
            <div className={styles.bandActions}>
              <Link
                href={protectedHref("/online")}
                className={styles.link}
                data-testid="landing-online-teaser"
              >
                Play online
                <ArrowRight size={14} strokeWidth={1.9} aria-hidden="true" />
              </Link>
              <Link
                href={protectedHref("/play")}
                className={styles.link}
                data-testid="landing-modes-link"
              >
                Choose a mode
                <ArrowRight size={14} strokeWidth={1.9} aria-hidden="true" />
              </Link>
            </div>
          </div>
          <div className={styles.bandViz} aria-hidden="true">
            <div className={`${styles.viz} ${styles.vizPlay}`}>
              <div className={styles.playTop}>
                <span>Turn 3 · Your turn</span>
                <span className={styles.score}>
                  You <b>2</b> – 1 Opp
                </span>
              </div>
              <div className={styles.playField}>
                <div className={styles.playFieldHead}>
                  <b>Void Gate</b>
                  <span className="chip chip-gold">Contested</span>
                  <span className={`chip chip-muted ${styles.playFieldMeta}`}>First to 8</span>
                </div>
                <div className={styles.playUnits}>
                  {library.slice(0, 2).map((card) => (
                    <span key={card.name} className={styles.playUnit}>
                      <CardArt card={card} sizes="56px" frameClassName={styles.playUnitFrame} />
                    </span>
                  ))}
                  <span className={styles.chainBox}>
                    <span className={styles.chainLabel}>Chain · 1 pending</span>
                    <span>
                      <b>Incinerate</b> · 2 Energy · Fury
                    </span>
                    <span>Deal 2 to a unit at a battlefield.</span>
                  </span>
                </div>
              </div>
            </div>
          </div>
        </article>
      </section>

      <section className={styles.archive} aria-labelledby="archive-title">
        <div className={styles.sectHead}>
          <div>
            <p className="overline">From the archive</p>
            <h2 id="archive-title" className={styles.sectTitle}>
              The cards behind the starter decks
            </h2>
          </div>
          <Link href={protectedHref("/cards")} className={`${styles.link} ${styles.hideMobile}`}>
            View all {stats.cards} cards
            <ArrowRight size={14} strokeWidth={1.9} aria-hidden="true" />
          </Link>
        </div>
        <div className={styles.archiveLayout}>
          <div className={styles.featGrid}>
            {featured.map((card) => (
              <Link
                key={card.name}
                href={protectedHref(`/cards?q=${encodeURIComponent(card.name)}`)}
                className={styles.featCard}
                data-testid="landing-featured-card"
                data-card-name={card.name}
              >
                <span className={styles.featArt}>
                  <CardArt
                    card={card}
                    sizes="(max-width: 720px) 30vw, 190px"
                    frameClassName={styles.featFrame}
                  />
                </span>
                <span className={styles.featName}>{card.name}</span>
                <span className={styles.featMeta}>
                  {card.type.charAt(0).toUpperCase() + card.type.slice(1)}
                  {card.energyCost === null ? "" : ` · ${card.energyCost}`}
                  {formatMight(card)}
                </span>
              </Link>
            ))}
          </div>

          <aside
            className={styles.spotlight}
            data-testid="landing-spotlight"
            data-card-name={spotlight.name}
            aria-labelledby="spotlight-title"
          >
            <p className="overline">Card of the day</p>
            <div className={styles.spotlightArt}>
              <CardArt
                card={spotlight}
                sizes="(max-width: 720px) 55vw, 280px"
                alt={spotlight.name}
                frameClassName={styles.spotlightFrame}
              />
            </div>
            <h3 id="spotlight-title" className={styles.spotlightName}>
              {spotlight.name}
            </h3>
            <p className={styles.spotlightMeta} data-testid="landing-spotlight-meta">
              {spotlightMeta}
            </p>
            {spotlight.domains.length > 0 && (
              <p className={styles.spotlightDomains}>
                {spotlight.domains.map((d) => d.charAt(0).toUpperCase() + d.slice(1)).join(" / ")}
              </p>
            )}
            <SpotlightText card={spotlight} />
            <Link
              href={protectedHref(`/cards?q=${encodeURIComponent(spotlight.name)}`)}
              className={styles.link}
            >
              Open in the library
              <ArrowRight size={14} strokeWidth={1.9} aria-hidden="true" />
            </Link>
          </aside>
        </div>
      </section>

      <section className={styles.playBlock} aria-labelledby="play-title">
        <div className={styles.sectHead}>
          <div>
            <p className="overline">Ready to play</p>
            <h2 id="play-title" className={styles.sectTitle}>
              Don&apos;t just collect: play
            </h2>
          </div>
        </div>
        <div className={styles.tiles}>
          <Link
            href={protectedHref("/online")}
            className={`${styles.tile} ${styles.tileFeatured}`}
            data-testid="landing-play-tile"
          >
            <Users className={styles.tileIcon} size={20} strokeWidth={1.7} aria-hidden="true" />
            <h3 className={styles.tileTitle}>Online 1v1</h3>
            <p className={styles.tileText}>
              Find a live opponent in the Match Finder, or open a private room and share the code.
            </p>
            <span className={styles.tileAction}>
              Find a match
              <ArrowRight size={14} strokeWidth={1.9} aria-hidden="true" />
            </span>
          </Link>
          <Link
            href={protectedHref("/practice?vs=bot")}
            className={styles.tile}
            data-testid="landing-play-tile"
          >
            <Bot className={styles.tileIcon} size={20} strokeWidth={1.7} aria-hidden="true" />
            <h3 className={styles.tileTitle}>Practice vs bot</h3>
            <p className={styles.tileText}>
              Face the computer opponent with the full rules engine enforced, from mulligan to final
              point.
            </p>
            <span className={styles.tileAction}>
              Start a match
              <ArrowRight size={14} strokeWidth={1.9} aria-hidden="true" />
            </span>
          </Link>
          <Link
            href={protectedHref("/decks/new")}
            className={styles.tile}
            data-testid="landing-play-tile"
          >
            <Layers className={styles.tileIcon} size={20} strokeWidth={1.7} aria-hidden="true" />
            <h3 className={styles.tileTitle}>Deck Builder</h3>
            <p className={styles.tileText}>
              Pick a Legend and Chosen Champion. Copy limits, domain identity and the energy curve
              validate as you add cards.
            </p>
            <span className={styles.tileAction}>
              Build a deck
              <ArrowRight size={14} strokeWidth={1.9} aria-hidden="true" />
            </span>
          </Link>
          <Link
            href={protectedHref("/practice?vs=hotseat")}
            className={styles.tile}
            data-testid="landing-play-tile"
          >
            <Users className={styles.tileIcon} size={20} strokeWidth={1.7} aria-hidden="true" />
            <h3 className={styles.tileTitle}>Hot-seat</h3>
            <p className={styles.tileText}>
              Play both sides on one screen with undo, redo and a turn log beside the board.
            </p>
            <span className={styles.tileAction}>
              Pass the phone
              <ArrowRight size={14} strokeWidth={1.9} aria-hidden="true" />
            </span>
          </Link>
        </div>
      </section>

      <section className={styles.ctaBand} aria-labelledby="cta-title">
        <div>
          <h2 id="cta-title" className={styles.ctaTitle}>
            Ready for your first match?
          </h2>
          <p className={styles.ctaText}>
            Find a 1v1 match online in under a minute, or practice against the bot. Free, no
            download, works on phone.
          </p>
        </div>
        <div className={styles.ctaActions}>
          <Link href={protectedHref("/online")} className="btn btn-outline">
            <Users size={16} strokeWidth={1.9} aria-hidden="true" />
            Play online
          </Link>
          <Link href={protectedHref("/practice?vs=bot")} className="btn btn-secondary">
            Practice vs bot
          </Link>
        </div>
      </section>
    </main>
  );
}
