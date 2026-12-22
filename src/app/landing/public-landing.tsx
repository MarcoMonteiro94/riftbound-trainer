import {
  ArrowDown,
  ArrowRight,
  Bot,
  DoorOpen,
  Eye,
  Layers,
  LibraryBig,
  LogIn,
  Palette,
  Search,
  Smartphone,
  Swords,
  Users,
  WifiOff,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { CardImage, DomainGlyph } from "@/components/cards";
import { ThemeToggle } from "@/components/shell/ThemeToggle";
import type { GoogleAuthStartResult, GoogleOAuthStatus } from "@/lib/auth/types";
import { getCardCatalog, STARTER_DECKS, type CatalogCard } from "@/lib/sim/cards";
import { DOMAINS } from "@/lib/sim/engine";
import { COSMETICS_ENABLED } from "@/lib/cosmetics";
import {
  archiveFeatured,
  deckCurve,
  deckPreviewRows,
  landingStats,
  libraryPreview,
} from "@/app/landing-model";
import { LandingGoogleButton } from "./landing-google-button";
import styles from "./landing.module.css";

export interface PublicLandingProps {
  readonly googleStatus?: GoogleOAuthStatus | undefined;
  readonly startGoogleAuthAction: (input: {
    readonly next?: string | undefined;
  }) => Promise<GoogleAuthStartResult>;
  /** Navegação injetável nos testes de componente. */
  readonly navigateTo?: ((url: string) => void) | undefined;
}

interface Feature {
  readonly title: string;
  readonly body: string;
  readonly icon: LucideIcon;
}

interface Step {
  readonly title: string;
  readonly body: string;
}

function CardArt({
  card,
  sizes,
  frameClassName,
  priority = false,
}: {
  readonly card: CatalogCard;
  readonly sizes: string;
  readonly frameClassName?: string | undefined;
  readonly priority?: boolean;
}) {
  return (
    <CardImage
      src={card.imageUrl}
      alt=""
      sizes={sizes}
      priority={priority}
      frameClassName={frameClassName}
      fallback={<span className={styles.artFallback}>{card.name}</span>}
    />
  );
}

function BrandMark() {
  return (
    <span className={styles.brandMark} aria-hidden="true">
      <svg viewBox="0 0 32 32" focusable="false">
        <path d="M16 2 29 16 16 30 3 16z" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <path d="M16 8.5 23 16l-7 7.5L9 16z" fill="currentColor" />
        <path d="M16 12.5 19 16l-3 3.5L13 16z" fill="var(--color-bg-deep)" />
      </svg>
    </span>
  );
}

function Brand() {
  return (
    <Link href="/" className={styles.brand} aria-label="Riftbound Trainer home">
      <BrandMark />
      <span className={styles.brandWord} aria-hidden="true">
        <b>RIFTBOUND</b>
        <i>Trainer · Archive</i>
      </span>
    </Link>
  );
}

/** Landing pública em `/` para visitantes sem sessão (#1043). */
export function PublicLanding({
  googleStatus = "unavailable",
  startGoogleAuthAction,
  navigateTo,
}: PublicLandingProps) {
  const catalog = getCardCatalog();
  const stats = landingStats(catalog);
  const fan = archiveFeatured().slice(0, 5);
  const library = libraryPreview();
  const annie = STARTER_DECKS[0]!;
  const mainCount = annie.mainDeck.reduce((sum, entry) => sum + entry.count, 0);
  const runeCount = annie.runes.reduce((sum, entry) => sum + entry.count, 0);
  const curve = deckCurve(annie);
  const curveMax = Math.max(1, ...curve);
  const deckRows = deckPreviewRows(annie);

  const features: readonly Feature[] = [
    {
      title: "Online 1v1",
      body: "Casual and ranked queues, private rooms with invite codes, live spectating and reconnect-safe seats.",
      icon: Swords,
    },
    {
      title: "Deck builder & import",
      body: "Build legal 40-card decks with live copy limits, domain identity, curve and slot counters. Import a list or export it again.",
      icon: Layers,
    },
    {
      title: "Card library",
      body: `Search and filter all ${stats.cards} cards by domain, type, cost and set, with real art and a large rules preview.`,
      icon: LibraryBig,
    },
    {
      title: "Practice & AI",
      body: "Train against the bot at several difficulty levels, play hot-seat, follow the guided tutorial and undo any play with a full turn log.",
      icon: Bot,
    },
    {
      title: "Play anywhere",
      body: "Responsive on phone and desktop, installable as a PWA, with an offline practice shell for when the connection drops.",
      icon: Smartphone,
    },
    ...(COSMETICS_ENABLED
      ? [
          {
            title: "Cosmetics",
            body: "Playmats, card backs and alternate card art let you make your table yours.",
            icon: Palette,
          },
        ]
      : []),
  ];

  const steps: readonly Step[] = [
    {
      title: "Create your account",
      body: "Sign up with email or Google in seconds and keep your decks and progress on every device.",
    },
    {
      title: "Pick or build a deck",
      body: "Start from a ready-to-play starter or build and import your own 40-card list with live legality checks.",
    },
    {
      title: "Take the board",
      body: "Queue online, invite a friend to a private room, or practice against the bot with the full rules engine.",
    },
  ];

  return (
    <div className={styles.landing} data-testid="public-landing">
      <header className={styles.header} data-testid="landing-header">
        <div className={styles.headerInner}>
          <Brand />
          <nav className={styles.nav} aria-label="Landing sections">
            <a href="#features" className={styles.navLink}>
              Features
            </a>
            <a href="#how-it-works" className={styles.navLink}>
              How it works
            </a>
            <a href="#online" className={styles.navLink}>
              Online 1v1
            </a>
          </nav>
          <div className={styles.headerActions}>
            <div className={styles.headerTheme}>
              <ThemeToggle />
            </div>
            <Link
              href="/login"
              className={`btn btn-ghost ${styles.headerBtn}`}
              data-testid="landing-header-sign-in"
            >
              Sign in
            </Link>
            <Link
              href="/login?mode=create"
              className={`btn btn-outline ${styles.headerBtn}`}
              data-testid="landing-header-create"
            >
              Create account
            </Link>
          </div>
        </div>
      </header>

      <main className={styles.main}>
        <section
          className={styles.hero}
          data-testid="public-landing-hero"
          aria-labelledby="landing-title"
        >
          <div className={`${styles.wrap} ${styles.heroGrid}`}>
            <div className={styles.heroCopy} data-testid="landing-hero-copy">
              <p className={styles.kicker}>
                <span className={styles.domains} aria-hidden="true">
                  {DOMAINS.map((domain) => (
                    <span key={domain} className={styles.domainIcon}>
                      <DomainGlyph domain={domain} />
                    </span>
                  ))}
                </span>
                <span className="overline">Riftbound TCG · Fan-made trainer</span>
              </p>
              <h1 id="landing-title" className={styles.title}>
                <span className={styles.srOnly}>Riftbound Trainer — </span>
                <span className={styles.titleLine}>Learn every card.</span>
                <span className={styles.titleLine}>Build the deck.</span>
                <span className={styles.titleAccent}>Take the board.</span>
              </h1>
              <p className={styles.lead} data-testid="public-landing-lead">
                Riftbound Trainer is a free, fan-made simulator for the Riftbound TCG. Play casual
                and ranked 1v1 online, build and import 40-card decks, search all {stats.cards}{" "}
                cards, and practice against the bot — on desktop and phone.
              </p>

              <div className={styles.heroCtas}>
                <Link
                  href="/login?mode=create"
                  className={`btn btn-primary ${styles.primaryCta}`}
                  data-testid="public-landing-create-cta"
                >
                  Create free account
                  <ArrowRight aria-hidden="true" size={16} strokeWidth={2} />
                </Link>
                <Link
                  href="/login"
                  className="btn btn-secondary"
                  data-testid="public-landing-sign-in-cta"
                >
                  <LogIn aria-hidden="true" size={16} strokeWidth={1.8} />
                  Sign in
                </Link>
              </div>

              <div className={styles.googleRow}>
                <LandingGoogleButton
                  googleStatus={googleStatus}
                  startGoogleAuthAction={startGoogleAuthAction}
                  navigateTo={navigateTo}
                />
                <Link
                  href="#how-it-works"
                  className={styles.howLink}
                  data-testid="public-landing-how-it-works-cta"
                >
                  See how it works
                  <ArrowDown aria-hidden="true" size={15} strokeWidth={1.9} />
                </Link>
              </div>

              <dl className={styles.stats} aria-label="Riftbound Trainer facts">
                <div className={styles.stat}>
                  <dt>cards in the library</dt>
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

            <div className={styles.heroSide} data-testid="public-landing-hero-side">
              <div className={styles.fan} data-testid="public-landing-fan">
                {fan.map((card, index) => (
                  <figure
                    key={card.name}
                    className={styles.fanCard}
                    data-testid="public-landing-fan-card"
                    data-card-name={card.name}
                  >
                    <CardArt
                      card={card}
                      sizes="(max-width: 720px) 24vw, 170px"
                      frameClassName={styles.fanFrame}
                      priority={index === 2}
                    />
                    <figcaption className={styles.srOnly}>{card.name}</figcaption>
                  </figure>
                ))}
              </div>
              <div className={styles.heroNote}>
                <span className="chip chip-gold">
                  <Users aria-hidden="true" size={12} strokeWidth={1.9} />
                  Online 1v1
                </span>
                <p className={styles.heroNoteText}>
                  <b>Turn 3</b> · You 2 – 1 Rival · Void Gate contested
                </p>
              </div>
            </div>
          </div>
        </section>

        <section
          id="online"
          className={styles.onlineSection}
          data-testid="public-landing-online"
          aria-labelledby="online-title"
        >
          <div className={`${styles.wrap} ${styles.onlineGrid}`}>
            <div className={styles.onlineCopy}>
              <p className="overline">Online 1v1</p>
              <h2 id="online-title" className={styles.sectionTitle}>
                Casual, ranked and private rooms — live on the table.
              </h2>
              <p>
                Queue for a casual or ranked match, open a private room and share the code, or watch
                a live table. The full rules engine runs on both boards, with timers and reconnect
                back into your seat.
              </p>
              <ul className={styles.onlinePoints}>
                <li>
                  <Swords aria-hidden="true" size={16} strokeWidth={1.8} />
                  Casual &amp; ranked queues
                </li>
                <li>
                  <DoorOpen aria-hidden="true" size={16} strokeWidth={1.8} />
                  Private rooms with invite codes
                </li>
                <li>
                  <Eye aria-hidden="true" size={16} strokeWidth={1.8} />
                  Spectate live rooms
                </li>
                <li>
                  <WifiOff aria-hidden="true" size={16} strokeWidth={1.8} />
                  Reconnect to your seat
                </li>
              </ul>
              <div className={styles.onlineCta}>
                <Link
                  href="/login"
                  className="btn btn-outline"
                  data-testid="public-landing-online-cta"
                >
                  Sign in to play online
                  <ArrowRight aria-hidden="true" size={16} strokeWidth={1.9} />
                </Link>
              </div>
            </div>

            <div className={styles.board} data-testid="public-landing-board">
              <div className={styles.boardTop}>
                <span className="chip chip-gold">Online 1v1</span>
                <span>Turn 3 · Your turn</span>
                <span className={styles.score}>
                  You <b>2</b> – 1 Rival
                </span>
              </div>
              <div className={styles.boardField}>
                <div className={styles.boardFieldHead}>
                  <b>Void Gate</b>
                  <span className="chip chip-gold">Contested</span>
                  <span className="chip chip-muted">First to 8</span>
                </div>
                <div className={styles.boardUnits}>
                  {library.slice(0, 2).map((card) => (
                    <figure key={card.name} className={styles.unit} data-card-name={card.name}>
                      <CardArt
                        card={card}
                        sizes="(max-width: 720px) 56px, 68px"
                        frameClassName={styles.unitFrame}
                      />
                      <figcaption className={styles.srOnly}>{card.name}</figcaption>
                    </figure>
                  ))}
                  <div className={styles.chainBox}>
                    <span className={styles.chainLabel}>Chain · 1 pending</span>
                    <b>Incinerate</b>
                    <span>Deal 2 to a unit at a battlefield.</span>
                  </div>
                </div>
              </div>
              <div className={styles.boardFooter}>
                <span>Full rules engine</span>
                <span>·</span>
                <span>Chain, Showdown, Focus</span>
                <span>·</span>
                <span>Reconnect-safe</span>
              </div>
            </div>
          </div>
        </section>

        <section
          id="features"
          className={styles.section}
          data-testid="public-landing-features"
          aria-labelledby="features-title"
        >
          <div className={styles.wrap}>
            <div className={styles.sectionHead}>
              <p className="overline">Everything in one trainer</p>
              <h2 id="features-title" className={styles.sectionTitle}>
                Built for learning the cards, building decks and playing real matches
              </h2>
            </div>
            <div className={styles.featureGrid} data-count={features.length}>
              {features.map((feature) => {
                const Icon = feature.icon;
                return (
                  <article
                    key={feature.title}
                    className={styles.feature}
                    data-testid="public-landing-feature"
                  >
                    <span className={styles.featureIcon} aria-hidden="true">
                      <Icon size={18} strokeWidth={1.8} />
                    </span>
                    <h3>{feature.title}</h3>
                    <p>{feature.body}</p>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        <section
          id="how-it-works"
          className={styles.stepsSection}
          data-testid="public-landing-how-it-works"
          aria-labelledby="how-title"
        >
          <div className={styles.wrap}>
            <div className={styles.sectionHead}>
              <p className="overline">How it works</p>
              <h2 id="how-title" className={styles.sectionTitle}>
                From sign-up to your first match in three steps
              </h2>
            </div>
            <ol className={styles.steps}>
              {steps.map((step, index) => (
                <li key={step.title} className={styles.step} data-testid="public-landing-step">
                  <span className={styles.stepNum} aria-hidden="true">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <h3>{step.title}</h3>
                  <p>{step.body}</p>
                </li>
              ))}
            </ol>
            <div className={styles.stepsCta}>
              <Link href="/login?mode=create" className="btn btn-outline">
                Create free account
                <ArrowRight aria-hidden="true" size={16} strokeWidth={1.9} />
              </Link>
              <Link href="/login" className="btn btn-ghost">
                Sign in
              </Link>
            </div>
          </div>
        </section>

        <section
          className={styles.showcase}
          data-testid="public-landing-showcase"
          aria-labelledby="showcase-title"
        >
          <div className={styles.wrap}>
            <div className={styles.sectionHead}>
              <p className="overline">Inside the trainer</p>
              <h2 id="showcase-title" className={styles.sectionTitle}>
                A real deck builder and a full card library
              </h2>
            </div>

            <article className={styles.band}>
              <div className={styles.bandCopy}>
                <p className="overline">Deck builder</p>
                <h3 className={styles.bandTitle}>Build a legal deck in minutes.</h3>
                <p>
                  Catalog on one side, deck on the other. Copy limits, domain identity, slot
                  counters and the energy curve update as you add cards, and the starter recipes are
                  one click away.
                </p>
              </div>
              <div className={styles.bandViz} aria-hidden="false">
                <div className={styles.counters}>
                  <span className={styles.counter}>
                    <b>{mainCount}</b>/{mainCount} <i>Main</i>
                  </span>
                  <span className={styles.counter}>
                    <b>{runeCount}</b>/{runeCount} <i>Runes</i>
                  </span>
                  <span className={styles.counter}>
                    <b>{annie.battlefields.length}</b>/{annie.battlefields.length}{" "}
                    <i>Battlefields</i>
                  </span>
                </div>
                <div className={styles.curve} aria-hidden="true">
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
                          style={{ height: `${Math.max(8, (count / curveMax) * 100)}%` }}
                        />
                      </span>
                      <span className={styles.curveCost}>{cost === 7 ? "7+" : cost}</span>
                    </span>
                  ))}
                </div>
                <div className={styles.deckRows}>
                  {deckRows.map((row) => (
                    <div key={row.name} className={styles.deckRow} data-card-name={row.card.name}>
                      <span className={styles.deckRowArt}>
                        <CardArt
                          card={row.card}
                          sizes="26px"
                          frameClassName={styles.deckRowFrame}
                        />
                      </span>
                      <b>{row.name}</b>
                      <span className={styles.deckRowCount}>×{row.count}</span>
                      <span className={styles.deckRowCost}>{row.card.energyCost ?? "–"}</span>
                    </div>
                  ))}
                </div>
              </div>
            </article>

            <article className={`${styles.band} ${styles.bandAlt}`}>
              <div className={styles.bandCopy}>
                <p className="overline">Card library</p>
                <h3 className={styles.bandTitle}>Search all {stats.cards} cards.</h3>
                <p>
                  Filter by domain, type, energy cost and set. Every card shows its real art, rules
                  text and stats, with a large preview and a dense grid built for comparing.
                </p>
              </div>
              <div className={styles.bandViz}>
                <div className={styles.libraryBar}>
                  <span className={styles.librarySearch}>
                    <Search aria-hidden="true" size={15} strokeWidth={1.8} />
                    Search {stats.cards} cards…
                  </span>
                  <span className="chip chip-gold">
                    <span className={styles.domainIcon} aria-hidden="true">
                      <DomainGlyph domain="fury" />
                    </span>
                    Fury
                  </span>
                </div>
                <div className={styles.libraryCards}>
                  {library.map((card) => (
                    <figure
                      key={card.name}
                      className={styles.libraryCard}
                      data-card-name={card.name}
                    >
                      <CardArt
                        card={card}
                        sizes="(max-width: 720px) 22vw, 130px"
                        frameClassName={styles.libraryFrame}
                      />
                      <figcaption className={styles.libraryName}>{card.name}</figcaption>
                    </figure>
                  ))}
                </div>
              </div>
            </article>
          </div>
        </section>

        <section className={styles.ctaBand} aria-labelledby="landing-cta-title">
          <div className={`${styles.wrap} ${styles.ctaInner}`}>
            <div>
              <p className="overline">Ready to play</p>
              <h2 id="landing-cta-title" className={styles.sectionTitle}>
                Take the board in your first match today.
              </h2>
              <p className={styles.ctaText}>
                Create a free account to open the full trainer — online 1v1, deck builder, card
                library and practice. Works on desktop and phone, no download.
              </p>
            </div>
            <div className={styles.ctaActions}>
              <Link
                href="/login?mode=create"
                className={`btn btn-outline ${styles.ctaBtn}`}
                data-testid="landing-footer-create"
              >
                Create free account
                <ArrowRight aria-hidden="true" size={16} strokeWidth={1.9} />
              </Link>
              <Link href="/login" className={`btn btn-secondary ${styles.ctaBtn}`}>
                Sign in
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className={styles.footer} data-testid="landing-footer">
        <div className={styles.footerInner}>
          <div className={styles.footerBrand}>
            <Brand />
            <p className={styles.footerTagline}>
              A fan-made simulator and trainer for the Riftbound card game.
            </p>
          </div>
          <nav className={styles.footerCol} aria-label="Landing">
            <h2 className={styles.footerHeading}>Explore</h2>
            <div className={styles.footerLinks}>
              <a href="#features" className={styles.footerLink}>
                Features
              </a>
              <a href="#how-it-works" className={styles.footerLink}>
                How it works
              </a>
              <a href="#online" className={styles.footerLink}>
                Online 1v1
              </a>
            </div>
          </nav>
          <div className={styles.footerCol}>
            <h2 className={styles.footerHeading}>Account</h2>
            <div className={styles.footerLinks}>
              <Link href="/login" className={styles.footerLink}>
                Sign in
              </Link>
              <Link href="/login?mode=create" className={styles.footerLink}>
                Create account
              </Link>
            </div>
          </div>
          <div className={styles.footerCol}>
            <h2 className={styles.footerHeading}>About &amp; legal</h2>
            <p className={styles.footerNote} data-testid="public-landing-footnote">
              Card data and art come from RiftHunt. Riftbound and all card art belong to Riot Games.
            </p>
            <p className={styles.footerNote} data-testid="public-landing-footnote">
              Riftbound Trainer is a fan-made project and is not affiliated with or endorsed by Riot
              Games.
            </p>
          </div>
        </div>
        <div className={styles.footerBase}>
          <p>Built for practice, deck building and learning the game.</p>
          <a
            href="https://rifthunt.com/"
            className={styles.footerLink}
            rel="noopener noreferrer"
            target="_blank"
          >
            Card art source
          </a>
        </div>
      </footer>
    </div>
  );
}
