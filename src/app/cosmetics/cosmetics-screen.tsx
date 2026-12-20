"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { CardImage } from "@/components/cards";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import {
  CARDBACKS,
  DEFAULT_CARDBACK_ID,
  DEFAULT_PLAYMAT_ID,
  DEFAULT_SEAT_COSMETICS,
  PLAYMATS,
  cardbackAssetUrl,
  cardbackOption,
  playmatAssetUrl,
  playmatOption,
  type CardbackId,
  type CosmeticOption,
  type PlaymatId,
  type SeatCosmetics,
} from "@/lib/cosmetics";
import { saveCosmeticsAction } from "./actions";
import styles from "./cosmetics.module.css";

export type AccountState = "guest" | "free" | "premium";

export interface AltArtDeckSummary {
  readonly id: string;
  readonly name: string;
  readonly count: number;
}

export interface CosmeticsScreenProps {
  readonly account: AccountState;
  readonly displayName: string | null;
  readonly email: string | null;
  readonly initialCosmetics: SeatCosmetics;
  readonly altArtDecks: readonly AltArtDeckSummary[];
  readonly sampleAltArtUrl: string | null;
  /** Override para testes de componente; em produção usa a server action. */
  readonly saveAction?: typeof saveCosmeticsAction;
}

type PickerKind = "playmat" | "cardback";

interface PreviewProps {
  readonly playmat: PlaymatId;
  readonly cardback: CardbackId;
}

function PlaymatSwatch({ id, className }: { readonly id: PlaymatId; readonly className?: string }) {
  const style = {
    "--playmat-dark": `url(${playmatAssetUrl(id, "dark")})`,
    "--playmat-light": `url(${playmatAssetUrl(id, "light")})`,
  } as CSSProperties;
  return (
    <span
      className={`${styles.playmatSwatch} ${className ?? ""}`}
      style={style}
      aria-hidden="true"
    />
  );
}

function CardbackSwatch({
  id,
  className,
}: {
  readonly id: CardbackId;
  readonly className?: string;
}) {
  return (
    <span
      className={`${styles.cardbackSwatch} ${className ?? ""}`}
      style={{ backgroundImage: `url(${cardbackAssetUrl(id)})` }}
      aria-hidden="true"
    />
  );
}

function OnTheTable({ playmat, cardback }: PreviewProps) {
  const playmatInfo = playmatOption(playmat);
  const cardbackInfo = cardbackOption(cardback);
  return (
    <div className={styles.conversionCard} data-testid="on-the-table">
      <h2 className={styles.cardTitle}>On the table</h2>
      <div
        className={styles.miniTable}
        role="img"
        aria-label={`${playmatInfo.name} playmat and ${cardbackInfo.name} card back on the table`}
      >
        <PlaymatSwatch id={playmat} className={styles.miniPlaymat} />
        <div className={styles.miniSide}>
          <span className={styles.miniLabel}>Opponent · hidden hand</span>
          <span className={styles.miniHand}>
            <CardbackSwatch id={cardback} className={styles.miniBack} />
            <CardbackSwatch id={cardback} className={styles.miniBack} />
            <CardbackSwatch id={cardback} className={styles.miniBack} />
          </span>
        </div>
        <div className={styles.miniSide}>
          <span className={styles.miniLabel}>Your side</span>
          <span className={styles.miniHand}>
            <span className={styles.miniCard} />
            <span className={styles.miniCard} />
            <CardbackSwatch id={cardback} className={styles.miniBack} />
          </span>
        </div>
      </div>
      <p className={styles.hint}>
        The opponent sees your playmat on your side and only the card back texture on hidden cards.
      </p>
    </div>
  );
}

function AccountChip({
  account,
  displayName,
  email,
}: {
  readonly account: AccountState;
  readonly displayName: string | null;
  readonly email: string | null;
}) {
  const name = displayName?.trim() || email?.split("@")[0] || "Player";
  if (account === "guest") {
    return (
      <span
        className={styles.accountChip}
        data-account="guest"
        data-testid="cosmetics-account-chip"
      >
        <b>Guest</b>
        <span>Not signed in</span>
      </span>
    );
  }
  return (
    <span
      className={styles.accountChip}
      data-account={account}
      data-testid="cosmetics-account-chip"
    >
      <b>{name}</b>
      <span>
        {account === "premium" ? "Premium active" : "Free account"}
        {account === "premium" ? <em className={styles.premiumBadge}>Premium</em> : null}
      </span>
    </span>
  );
}

function LockedPreviews({ sampleAltArtUrl }: { readonly sampleAltArtUrl: string | null }) {
  return (
    <section className={styles.locked} aria-labelledby="locked-preview-title">
      <h2 id="locked-preview-title" className={styles.sectionTitle}>
        Premium cosmetics preview
      </h2>
      <div className={styles.lockedGrid}>
        <div className={styles.lockedTile} aria-label="Locked" data-testid="locked-preview-playmat">
          <PlaymatSwatch id={DEFAULT_PLAYMAT_ID} className={styles.lockedPlaymat} />
          <span className={styles.lockedMeta}>
            <b>Playmat</b>
            <span className={styles.chip}>Premium</span>
          </span>
        </div>
        <div
          className={styles.lockedTile}
          aria-label="Locked"
          data-testid="locked-preview-cardback"
        >
          <CardbackSwatch id={DEFAULT_CARDBACK_ID} className={styles.lockedBack} />
          <span className={styles.lockedMeta}>
            <b>Card back</b>
            <span className={styles.chip}>Premium</span>
          </span>
        </div>
        <div className={styles.lockedTile} aria-label="Locked" data-testid="locked-preview-altart">
          <span className={styles.lockedAltArt}>
            <CardImage
              src={sampleAltArtUrl}
              sizes="96px"
              frameClassName={styles.lockedAltArtFrame}
              fallback={<span className={styles.altArtFallback}>Alt art</span>}
            />
          </span>
          <span className={styles.lockedMeta}>
            <b>Alt art in decks</b>
            <span className={styles.chip}>Premium</span>
          </span>
        </div>
      </div>
    </section>
  );
}

function PickerTiles({
  kind,
  options,
  selected,
  onSelect,
}: {
  readonly kind: PickerKind;
  readonly options: readonly CosmeticOption<string>[];
  readonly selected: string;
  readonly onSelect: (id: string) => void;
}) {
  const groupRef = useRef<HTMLDivElement>(null);
  const handleKey = (event: React.KeyboardEvent, index: number) => {
    if (!["ArrowDown", "ArrowRight", "ArrowUp", "ArrowLeft", "Home", "End"].includes(event.key)) {
      return;
    }
    event.preventDefault();
    let next = index;
    if (event.key === "Home") next = 0;
    else if (event.key === "End") next = options.length - 1;
    else if (event.key === "ArrowDown" || event.key === "ArrowRight")
      next = (index + 1) % options.length;
    else next = (index - 1 + options.length) % options.length;
    const target = groupRef.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]')?.[next];
    if (!target) return;
    target.focus();
    onSelect(options[next]!.id);
  };
  return (
    <div
      ref={groupRef}
      role="radiogroup"
      aria-label={kind === "playmat" ? "Playmat" : "Card back"}
      className={styles.pickerGrid}
    >
      {options.map((option, index) => {
        const checked = option.id === selected;
        return (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={checked ? 0 : -1}
            className={styles.pickerTile}
            data-testid={`cosmetic-option-${option.id}`}
            onClick={() => onSelect(option.id)}
            onKeyDown={(event) => handleKey(event, index)}
          >
            {kind === "playmat" ? (
              <PlaymatSwatch id={option.id as PlaymatId} className={styles.pickerSwatch} />
            ) : (
              <CardbackSwatch id={option.id as CardbackId} className={styles.pickerBack} />
            )}
            <span className={styles.tileText}>
              <b>{option.name}</b>
              <span>
                {option.isDefault ? "Default · " : ""}
                {option.domain === "neutral"
                  ? "Neutral"
                  : option.domain.charAt(0).toUpperCase() + option.domain.slice(1)}
              </span>
            </span>
            {checked ? (
              <span className={styles.tileCheck} aria-hidden="true">
                ✓
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

export function CosmeticsScreen({
  account,
  displayName,
  email,
  initialCosmetics,
  altArtDecks,
  sampleAltArtUrl,
  saveAction = saveCosmeticsAction,
}: CosmeticsScreenProps) {
  const [saved, setSaved] = useState<SeatCosmetics>(initialCosmetics);
  const [draft, setDraft] = useState<SeatCosmetics>(initialCosmetics);
  const [view, setView] = useState<"overview" | PickerKind>("overview");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedStatus, setSavedStatus] = useState<string | null>(null);
  const [premiumInfo, setPremiumInfo] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);
  const pickerTitleId = useId();

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    headingRef.current?.focus();
  }, [view]);

  const dirty = draft.playmat !== saved.playmat || draft.cardback !== saved.cardback;
  const altArtTotal = altArtDecks.reduce((total, deck) => total + deck.count, 0);
  const firstAltArtDeck = altArtDecks[0] ?? null;

  async function persist(next: SeatCosmetics, successMessage: string) {
    if (saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      const result = await saveAction({ playmatId: next.playmat, cardbackId: next.cardback });
      if (!result.ok) {
        setSaveError(
          result.error === "Couldn't save your selection. Check your connection and try again."
            ? result.error
            : `Couldn't save your selection. Check your connection and try again.`,
        );
        return;
      }
      setSaved({ playmat: result.value.playmatId, cardback: result.value.cardbackId });
      setDraft({ playmat: result.value.playmatId, cardback: result.value.cardbackId });
      setSavedStatus(successMessage);
    } catch {
      setSaveError("Couldn't save your selection. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  function enterPicker(kind: PickerKind) {
    setDraft(saved);
    setSaveError(null);
    setSavedStatus(null);
    setView(kind);
  }

  if (account !== "premium") {
    return (
      <div className={styles.page} data-testid="cosmetics-screen" data-account={account}>
        <header className={styles.head}>
          <div>
            <span className={styles.kicker}>You</span>
            <h1 className={styles.title}>Cosmetics</h1>
            <p className={styles.lede}>
              Personalize your table with a playmat, a card back and official alternate art.
            </p>
          </div>
          <AccountChip account={account} displayName={displayName} email={email} />
        </header>
        <section
          className={styles.notice}
          aria-labelledby="cosmetics-notice-title"
          data-testid="cosmetics-notice"
        >
          <span className={styles.noticeMark} aria-hidden="true">
            ◇
          </span>
          <div className={styles.noticeBody}>
            <h2 id="cosmetics-notice-title" className={styles.noticeTitle}>
              {account === "guest"
                ? "Cosmetics are a Premium feature"
                : "Premium isn't active on this account"}
            </h2>
            {account === "guest" ? (
              <p>
                Sign in to check whether Premium is active on your account. Practice, decks and
                casual online play work without an account.
              </p>
            ) : (
              <>
                <p>
                  Cosmetics unlock with Premium. During preview, Premium is enabled manually on an
                  account — billing isn&apos;t available yet.
                </p>
                <p id="premium-note" className={styles.hint}>
                  Premium is checked from your account profile. No purchase is made from this
                  screen.
                </p>
              </>
            )}
            <div className={styles.noticeActions} data-testid="cosmetics-notice-actions">
              {account === "guest" ? (
                <Link
                  href="/login?next=/cosmetics"
                  className={styles.primary}
                  data-testid="cosmetics-sign-in"
                >
                  Sign in
                </Link>
              ) : (
                <button
                  type="button"
                  className={styles.primary}
                  aria-describedby="premium-note"
                  data-testid="cosmetics-get-premium"
                  onClick={() =>
                    setPremiumInfo(
                      "Premium billing isn't available yet. Premium is enabled manually on your account during preview.",
                    )
                  }
                >
                  Get Premium
                </button>
              )}
              <Link
                href="/login"
                className={styles.secondary}
                data-testid="cosmetics-back-to-profile"
              >
                Back to profile
              </Link>
            </div>
            {premiumInfo !== null ? (
              <>
                <p role="status" className={styles.statusLine} data-testid="premium-info">
                  {premiumInfo}
                </p>
                <button
                  type="button"
                  className={`${styles.secondary} ${styles.noticeRetry}`}
                  data-testid="premium-try-again"
                  onClick={() => setPremiumInfo(null)}
                >
                  Try again
                </button>
              </>
            ) : null}
          </div>
        </section>
        <LockedPreviews sampleAltArtUrl={sampleAltArtUrl} />
      </div>
    );
  }

  if (view !== "overview") {
    const kind: PickerKind = view;
    const title = kind === "playmat" ? "Playmat" : "Card back";
    const selectedId = kind === "playmat" ? draft.playmat : draft.cardback;
    const selectedInfo =
      kind === "playmat" ? playmatOption(draft.playmat) : cardbackOption(draft.cardback);
    const options = kind === "playmat" ? PLAYMATS : CARDBACKS;
    const setSelection = (id: string) => {
      setSaveError(null);
      setSavedStatus(null);
      if (kind === "playmat") setDraft((current) => ({ ...current, playmat: id as PlaymatId }));
      else setDraft((current) => ({ ...current, cardback: id as CardbackId }));
    };
    return (
      <div
        className={styles.page}
        data-testid="cosmetics-screen"
        data-account="premium"
        data-view={kind}
      >
        <header className={styles.head}>
          <div>
            <button
              type="button"
              className={styles.back}
              data-testid="cosmetics-picker-back"
              onClick={() => {
                setView("overview");
                setSaveError(null);
              }}
            >
              ← Cosmetics
            </button>
            <h1 ref={headingRef} tabIndex={-1} id={pickerTitleId} className={styles.title}>
              {title}
            </h1>
            <p className={styles.lede}>
              {kind === "playmat"
                ? "Choose the mat under your side of the table. It shows on your side in practice and online."
                : "Choose the texture for your deck, piles and hidden cards. Texture only: nothing on the back identifies a card."}
            </p>
          </div>
          <AccountChip account="premium" displayName={displayName} email={email} />
        </header>

        <div className={styles.pickerLayout}>
          <section className={styles.previewPanel} aria-label={`${title} preview`}>
            <span className={styles.previewChip} data-testid="picker-dirty-chip">
              {dirty ? "Unsaved" : "Saved"}
            </span>
            <h2 className={styles.previewTitle}>{selectedInfo.name}</h2>
            {kind === "playmat" ? (
              <div
                className={styles.previewStage}
                role="img"
                aria-label={`${selectedInfo.name} playmat preview`}
                data-testid="picker-preview"
              >
                <PlaymatSwatch id={draft.playmat} className={styles.previewPlaymat} />
                <div className={styles.previewMiniTable}>
                  <div className={styles.previewSide}>
                    <span className={styles.miniLabel}>Opponent</span>
                    <span className={styles.previewCards}>
                      <CardbackSwatch id={saved.cardback} className={styles.miniBack} />
                    </span>
                  </div>
                  <div className={styles.previewSide}>
                    <span className={styles.miniLabel}>Your side</span>
                    <span className={styles.previewCards}>
                      <span className={styles.miniCard} />
                      <span className={styles.miniCard} />
                      <CardbackSwatch id={saved.cardback} className={styles.miniBack} />
                    </span>
                  </div>
                </div>
              </div>
            ) : (
              <div
                className={styles.previewStageBack}
                role="img"
                aria-label={`${selectedInfo.name} card back preview`}
                data-testid="picker-preview"
              >
                <CardbackSwatch id={draft.cardback} className={styles.bigBack} />
                <span className={styles.backFan} aria-hidden="true">
                  <CardbackSwatch id={draft.cardback} className={styles.fanBack} />
                  <CardbackSwatch id={draft.cardback} className={styles.fanBack} />
                  <CardbackSwatch id={draft.cardback} className={styles.fanBack} />
                </span>
                <span className={styles.chip}>Texture only</span>
              </div>
            )}
            <p className={styles.description}>{selectedInfo.description}</p>
            <div className={styles.previewChips}>
              <span className={styles.chip}>
                {selectedInfo.domain === "neutral"
                  ? "Neutral"
                  : selectedInfo.domain.charAt(0).toUpperCase() + selectedInfo.domain.slice(1)}
              </span>
              <span className={styles.chip}>Dark + light</span>
            </div>
          </section>

          <div className={styles.pickerColumn}>
            <section className={styles.pickerCard} aria-label={title}>
              <PickerTiles
                kind={kind}
                options={options}
                selected={selectedId}
                onSelect={setSelection}
              />
              {kind === "cardback" ? (
                <p className={styles.hint}>
                  All hidden cards use the same texture. Nothing on the back identifies the card,
                  its owner&apos;s hand or the deck order.
                </p>
              ) : null}
            </section>
            <section className={styles.actionsCard} aria-label="Save cosmetics">
              {saveError !== null ? (
                <p role="alert" className={styles.error} data-testid="cosmetics-error">
                  {saveError}
                </p>
              ) : null}
              <div className={styles.actionsRow}>
                {saveError !== null ? (
                  <button
                    type="button"
                    className={styles.primary}
                    data-testid="cosmetics-try-again"
                    onClick={() =>
                      void persist(
                        draft,
                        kind === "playmat" ? "Cosmetics saved." : "Cosmetics saved.",
                      )
                    }
                  >
                    Try again
                  </button>
                ) : (
                  <button
                    type="button"
                    className={styles.primary}
                    aria-disabled={!dirty || saving}
                    data-testid="cosmetics-save"
                    onClick={() => {
                      if (dirty && !saving) void persist(draft, "Cosmetics saved.");
                    }}
                  >
                    {saving ? "Saving…" : "Save changes"}
                  </button>
                )}
                <button
                  type="button"
                  className={styles.secondary}
                  data-testid="cosmetics-reset-default"
                  onClick={() => {
                    setSaveError(null);
                    setSavedStatus(null);
                    setDraft(
                      kind === "playmat"
                        ? { ...draft, playmat: DEFAULT_PLAYMAT_ID }
                        : { ...draft, cardback: DEFAULT_CARDBACK_ID },
                    );
                  }}
                >
                  Reset to default
                </button>
              </div>
              {savedStatus !== null ? (
                <p role="status" className={styles.statusLine} data-testid="saved-status">
                  {savedStatus}
                </p>
              ) : null}
              <p className={styles.hint}>
                Saving keeps your previous selection until you confirm. The default is Archive Gold.
              </p>
            </section>
          </div>
        </div>
      </div>
    );
  }

  const playmatInfo = playmatOption(saved.playmat);
  const cardbackInfo = cardbackOption(saved.cardback);
  return (
    <div className={styles.page} data-testid="cosmetics-screen" data-account="premium">
      <header className={styles.head}>
        <div>
          <span className={styles.kicker}>You</span>
          <h1 className={styles.title}>Cosmetics</h1>
          <p className={styles.lede}>
            Your playmat and card back save to your account. Alt art saves with its deck.
          </p>
        </div>
        <AccountChip account="premium" displayName={displayName} email={email} />
      </header>

      {savedStatus !== null ? (
        <p role="status" className={styles.savedBanner} data-testid="saved-status">
          {savedStatus}
        </p>
      ) : null}
      {saveError !== null ? (
        <div className={styles.errorBanner} role="alert" data-testid="cosmetics-error">
          <p>{saveError}</p>
          <button
            type="button"
            className={styles.primary}
            data-testid="cosmetics-try-again"
            onClick={() => void persist(draft, "Cosmetics saved.")}
          >
            Try again
          </button>
        </div>
      ) : null}

      <div className={styles.hero}>
        <section className={styles.summary} aria-labelledby="cosmetics-summary-title">
          <div className={styles.summaryHead}>
            <h2 id="cosmetics-summary-title" className={styles.cardTitle}>
              Your table
            </h2>
            <span className={styles.premiumBadge}>Premium</span>
          </div>
          <div className={styles.tiles}>
            <article className={styles.tile} data-testid="cosmetic-tile-playmat">
              <PlaymatSwatch id={saved.playmat} className={styles.tileSwatch} />
              <div className={styles.tileText}>
                <span className={styles.tileLabel}>Playmat</span>
                <b>{playmatInfo.name}</b>
                <span>{playmatInfo.description}</span>
                <Link
                  href="/cosmetics?picker=playmat"
                  className={styles.secondary}
                  data-testid="change-playmat"
                  onClick={(event) => {
                    event.preventDefault();
                    enterPicker("playmat");
                  }}
                >
                  Change playmat
                </Link>
              </div>
            </article>
            <article className={styles.tile} data-testid="cosmetic-tile-cardback">
              <CardbackSwatch id={saved.cardback} className={styles.tileBack} />
              <div className={styles.tileText}>
                <span className={styles.tileLabel}>Card back</span>
                <b>{cardbackInfo.name}</b>
                <span>{cardbackInfo.description}</span>
                <Link
                  href="/cosmetics?picker=cardback"
                  className={styles.secondary}
                  data-testid="change-cardback"
                  onClick={(event) => {
                    event.preventDefault();
                    enterPicker("cardback");
                  }}
                >
                  Change card back
                </Link>
              </div>
            </article>
            <article
              className={`${styles.tile} ${styles.tileWide}`}
              data-testid="cosmetic-tile-altart"
            >
              <span className={styles.altArtBadge}>{altArtTotal} custom</span>
              <div className={styles.tileText}>
                <span className={styles.tileLabel}>Alt art in decks</span>
                <b>
                  {altArtTotal === 0
                    ? "No alternate art yet"
                    : altArtTotal === 1
                      ? "1 card uses alternate art"
                      : `${altArtTotal} cards use alternate art`}
                </b>
                <span>
                  {firstAltArtDeck === null
                    ? "Open a deck editor and choose Art on any card with official alternate art."
                    : `${firstAltArtDeck.count} ${firstAltArtDeck.count === 1 ? "card" : "cards"} in ${firstAltArtDeck.name}.`}
                </span>
                <Link
                  href={firstAltArtDeck === null ? "/decks" : `/decks/${firstAltArtDeck.id}`}
                  className={styles.secondary}
                  data-testid="open-deck-editor"
                >
                  {firstAltArtDeck === null ? "Open decks" : "Open deck editor"}
                </Link>
              </div>
            </article>
          </div>
          <div className={styles.summaryFoot}>
            <button
              type="button"
              className={styles.danger}
              data-testid="reset-cosmetics"
              onClick={() => setConfirmReset(true)}
            >
              Reset cosmetics
            </button>
            <p className={styles.hint}>
              Playmat and card back save to your account. Alt art saves with its deck.
            </p>
          </div>
        </section>
        <OnTheTable playmat={saved.playmat} cardback={saved.cardback} />
      </div>

      {confirmReset ? (
        <ConfirmDialog
          title="Reset cosmetics to defaults?"
          cancelLabel="Cancel"
          confirmLabel="Reset cosmetics"
          confirmTestId="confirm-reset-cosmetics"
          cancelTestId="cancel-reset-cosmetics"
          onCancel={() => setConfirmReset(false)}
          onConfirm={() => {
            setConfirmReset(false);
            setDraft(DEFAULT_SEAT_COSMETICS);
            void persist(DEFAULT_SEAT_COSMETICS, "Cosmetics reset to defaults.");
          }}
        >
          <p>
            Your playmat and card back return to Archive Gold. Alternate art in decks is not
            changed.
          </p>
        </ConfirmDialog>
      ) : null}
    </div>
  );
}
