"use client";

/**
 * The chain panel (#116, #474, #537). It shows the items on the chain (top
 * first), who has Priority or Focus, the chain state (Open/Closed,
 * Neutral/Showdown) and, while the chain holds something, the primary button.
 * The button is derived only from the `legalIntents` of the seat the screen
 * plays: passPriority ("Resolve" when the pass lets the top item resolve, "Pass"
 * otherwise; see `useMainAction`),
 * passFocus ("Pass Focus") or endTurn ("End Turn").
 *
 * Desktop: it sits in the side column. The status lines come first, then the
 * Resolve/Pass button, the large top card with the cards under it fanned
 * behind, then a strip of 36x50 thumbnails in chain order.
 *
 * Phones: a compact floating card over the table (never a modal), with its
 * own Resolve/Pass button. It only appears while the chain holds something.
 * The state lines wrap instead of truncating. Tapping the card opens the item
 * list; it starts closed so the board stays visible, and the card itself
 * names the top item.
 *
 * Which seat the screen plays comes from outside (the hot-seat of #123); "You" is that seat.
 */

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { useResponseWindow } from "./response-window-context";
import type {
  CardDefinitionMap,
  CardInstanceId,
  ChainItem,
  IntentInput,
  Seat,
} from "@/lib/sim/engine";
import { useDispatch, useLegalIntents, usePendingDecision, useView } from "@/lib/sim/client/react";
import { findCatalogCard } from "@/lib/sim/cards";
import { CardImage, ViewCardButton } from "@/components/cards";
import { catalogPreview } from "@/components/cards/catalog-preview";
import { TargetArrow } from "./TargetArrow";
import styles from "./chain-panel.module.css";
import { useOpponentName } from "./opponent-name";
import { useBeacon, useFocusSpotlight } from "@/components/focus/focus-context";
import { useMainButtonPosition } from "./use-main-button-position";
import { ShortcutKey } from "./ShortcutKey";
import { shortcutAriaKeys } from "./shortcuts";

export interface ChainPanelProps {
  /** The seat the screen plays now: "You" in the copy. */
  readonly seat: Seat;
  readonly defs: CardDefinitionMap;
}

type MainAction = Extract<IntentInput, { type: "passPriority" | "passFocus" | "endTurn" }>;

const LABELS: Readonly<Record<MainAction["type"], string>> = {
  passPriority: "Pass",
  passFocus: "Pass Focus",
  endTurn: "End Turn",
};

function isMainAction(intent: IntentInput): intent is MainAction {
  return intent.type === "passPriority" || intent.type === "passFocus" || intent.type === "endTurn";
}

/** The key that triggers an available main action, or null when it cannot fire. */
function actionShortcut(intent: MainAction | undefined): "main" | "endTurn" | null {
  if (intent === undefined) return null;
  return intent.type === "endTurn" ? "endTurn" : "main";
}

/**
 * Where the primary action sits (#537): the chain, the showdown prompt, the
 * action column, or — in the Center layout (#1294) — the band between the
 * battlefields and the player's zone.
 */
export type ActionPlace = "column" | "chain" | "showdown" | "band";

/**
 * Whether `seat`'s pass of Priority reads "Resolve" rather than "Pass".
 * 339.1: once every other player has passed in sequence, this pass resolves
 * the top item. #594 (spec §7, as in the RiftAtlas): while the owner of the
 * top item holds Priority, the owner's pass is "Resolve" too; the owner does
 * not answer their own item and lets it resolve unless the other player
 * responds. "Pass" stays for passing over the other player's item.
 */
export function passResolves(
  chain: {
    readonly items: readonly Pick<ChainItem, "controller">[];
    readonly priority: Seat | null;
    readonly passes: readonly Seat[];
  },
  seat: Seat,
): boolean {
  const top = chain.items[chain.items.length - 1];
  if (top === undefined) return false;
  if (chain.passes.some((other) => other !== seat)) return true;
  return top.controller === seat && chain.priority === seat;
}

/**
 * The primary action and where it sits (#537, spec §7). It lives in one place
 * at a time, next to what it decides: on the chain panel while the chain holds
 * something ("Resolve" once the other player has passed or while its owner
 * holds Priority, "Pass" otherwise), on the
 * showdown prompt beside the contested battlefield while a Showdown is open
 * ("Pass Focus"), and in the action column otherwise ("End Turn").
 */
export function useMainAction(seat: Seat) {
  const view = useView(seat);
  const intents = useLegalIntents(seat);
  const count = view.chain.items.length;
  const over = view.status.kind === "finished";
  const intent = intents.find(isMainAction);
  const kind: MainAction["type"] =
    intent?.type ?? (count > 0 ? "passPriority" : view.showdown ? "passFocus" : "endTurn");
  const place: ActionPlace = over
    ? "column"
    : count > 0
      ? "chain"
      : view.showdown !== null
        ? "showdown"
        : "column";
  const resolves = kind === "passPriority" && passResolves(view.chain, seat);
  return { intent, kind, place, over, label: resolves ? "Resolve" : LABELS[kind] };
}

/**
 * The primary turn/chain action (End Turn, Pass, Resolve, Pass Focus). Each
 * place renders it; only the place `useMainAction` names shows the button.
 * The column keeps its empty dock, so the board does not shift.
 */
export function ChainAction({
  seat,
  place = "column",
}: {
  readonly seat: Seat;
  readonly place?: ActionPlace;
}) {
  const position = useMainButtonPosition();
  const centered = position === "center";
  const isBand = place === "band";
  const action = useMainAction(seat);
  const view = useView(seat);
  const intents = useLegalIntents(seat);
  const dispatch = useDispatch();
  const decision = usePendingDecision(seat);
  const response = useResponseWindow();
  const spotlight = useFocusSpotlight();
  const lockRef = useRef(0);
  const unlockTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [locked, setLocked] = useState(false);
  const lock = (ms: number) => {
    lockRef.current = Date.now() + ms;
    setLocked(true);
    if (unlockTimer.current !== null) clearTimeout(unlockTimer.current);
    unlockTimer.current = setTimeout(() => {
      unlockTimer.current = null;
      setLocked(false);
    }, ms);
  };
  useEffect(
    () => () => {
      if (unlockTimer.current !== null) clearTimeout(unlockTimer.current);
    },
    [],
  );
  const [error, setError] = useState<string | null>(null);
  const window = response?.window ?? null;
  const ownsAction =
    view.turn.turnPlayer === seat || view.chain.priority === seat || view.showdown?.focus === seat;
  const waiting =
    isBand &&
    centered &&
    !action.over &&
    action.intent === undefined &&
    (decision === null ? !ownsAction : decision.seat !== seat);
  const decisionMine = decision !== null && decision.seat === seat;
  const playableOrMovable = intents.some(
    (intent) =>
      intent.type === "playCard" || intent.type === "hide" || intent.type === "standardMove",
  );
  const bandGold =
    isBand &&
    action.kind === "endTurn" &&
    action.intent !== undefined &&
    !playableOrMovable &&
    !decisionMine;
  const bandBeaconActive =
    isBand &&
    centered &&
    !action.over &&
    action.intent !== undefined &&
    spotlight !== null &&
    spotlight.yours;
  const classicBeaconActive =
    !isBand &&
    !centered &&
    action.place === place &&
    !action.over &&
    action.intent !== undefined &&
    spotlight !== null &&
    spotlight.yours;
  const beacon = useBeacon(
    centered ? bandBeaconActive : classicBeaconActive,
    spotlight?.key ?? null,
  );

  // #1294: the lock follows the action, not the click. When the bot or the
  // opponent swaps it under the pointer, a click aimed at the old one is ignored.
  const bandAction =
    !isBand || !centered ? null : window !== null ? "Respond…" : waiting ? "Waiting" : action.label;
  const shownAction = useRef(bandAction);
  useLayoutEffect(() => {
    const before = shownAction.current;
    shownAction.current = bandAction;
    if (before !== null && bandAction !== null && before !== bandAction) lock(500);
  }, [bandAction]);

  // Center (#1294): only the band renders the action; the panel, the showdown
  // prompt and the action column never repeat it. The column keeps its dock so
  // Switch seat and the phase stay put.
  if (centered && !isBand) {
    if (place === "column") {
      return (
        <div
          className={styles.actionDock}
          data-testid="chain-dock"
          data-moved={action.place}
          data-center="true"
        />
      );
    }
    return null;
  }
  if (!centered && isBand) return null;

  if (isBand) {
    if (action.over) return null;
    // #992: while the opponent's action awaits our legal response the button
    // becomes a neutral "Respond…" that only reopens the Respond dialog.
    if (window !== null) {
      return (
        <div className={styles.actionDock} data-testid="chain-dock" data-place="band">
          <button
            type="button"
            className={styles.action}
            data-testid="chain-action"
            data-kind="respond"
            data-place="band"
            data-respond="true"
            aria-haspopup="dialog"
            aria-expanded={response?.open}
            onClick={() => response?.reopen()}
          >
            Respond…
          </button>
        </div>
      );
    }
    const { intent } = action;
    const shortcut = actionShortcut(intent);
    return (
      <div className={styles.actionDock} data-testid="chain-dock" data-place="band">
        <button
          type="button"
          className={styles.action}
          data-testid="chain-action"
          data-kind={action.kind}
          data-place="band"
          data-gold={bandGold ? "true" : undefined}
          data-waiting={waiting ? "true" : undefined}
          data-locked={locked ? "true" : undefined}
          data-cued={bandBeaconActive ? "true" : undefined}
          data-beacon={beacon ? "true" : undefined}
          aria-keyshortcuts={shortcut === null ? undefined : shortcutAriaKeys(shortcut)}
          // The lock is not `disabled`: the button keeps taking focus back when a
          // decision closes, while clicks are ignored below.
          disabled={!intent}
          aria-disabled={locked ? true : undefined}
          onClick={(event) => {
            if (!intent) return;
            const now = Date.now();
            // The 500ms lock guards stale pointer clicks; the keyboard shortcut
            // marks its deliberate click so it fires at once.
            const keyboard =
              (event.nativeEvent as MouseEvent & { riftboundKeyboardShortcut?: boolean })
                .riftboundKeyboardShortcut === true;
            if (!keyboard && now < lockRef.current) {
              event.preventDefault();
              return;
            }
            const result = dispatch(intent);
            if (result.ok) lock(500);
            setError(result.ok ? null : result.error.message);
          }}
        >
          {bandAction}
          {shortcut === null ? null : <ShortcutKey shortcut={shortcut} />}
        </button>
        {error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
      </div>
    );
  }

  // Classic (#537, #578): the existing places and rules, unchanged.
  // #578: while this seat's decision is open the chain and the showdown wait on
  // it; their button would only sit there disabled next to the prompt, so it
  // steps aside. A seat waiting on the other's decision keeps it, disabled.
  if (place !== "column" && action.place === place && !action.intent && decision?.seat === seat) {
    return null;
  }
  // #666: with the match over there is no Priority to pass; the column keeps its empty dock.
  if (action.place !== place || action.over) {
    return place === "column" ? (
      <div className={styles.actionDock} data-testid="chain-dock" data-moved={action.place} />
    ) : null;
  }
  // #992: while the opponent's action awaits our legal response, the old
  // Resolve/Pass button becomes a neutral "Respond…" that only reopens the
  // Respond dialog. The only way to pass is inside the dialog.
  if (window != null && place === "chain") {
    return (
      <div className={styles.actionDock} data-testid="chain-dock" data-place={place}>
        <button
          type="button"
          className={styles.action}
          data-testid="chain-action"
          data-kind="respond"
          data-place={place}
          data-respond="true"
          aria-haspopup="dialog"
          aria-expanded={response?.open}
          onClick={() => response?.reopen()}
        >
          Respond…
        </button>
      </div>
    );
  }
  const { intent } = action;
  const shortcut = actionShortcut(intent);
  return (
    <div className={styles.actionDock} data-testid="chain-dock" data-place={place}>
      <button
        type="button"
        className={styles.action}
        data-testid="chain-action"
        data-kind={action.kind}
        data-place={place}
        data-cued={classicBeaconActive ? "true" : undefined}
        data-beacon={beacon ? "true" : undefined}
        aria-keyshortcuts={shortcut === null ? undefined : shortcutAriaKeys(shortcut)}
        disabled={!intent}
        onClick={() => {
          if (!intent) return;
          const result = dispatch(intent);
          setError(result.ok ? null : result.error.message);
        }}
      >
        {action.label}
        {shortcut === null ? null : <ShortcutKey shortcut={shortcut} />}
      </button>
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
    </div>
  );
}

/** The art of an item's source card, or its name on a plain tile. */
function ItemArt({
  name,
  sizes,
  className,
  depth,
  chainSource,
  chainTop,
}: {
  readonly name: string;
  readonly sizes: string;
  readonly className: string | undefined;
  readonly depth?: number;
  /** Marks the element the target arrow starts from. */
  readonly chainSource?: string;
  /** #578: marks the large top card a decision from the chain sits beside. */
  readonly chainTop?: boolean;
}) {
  const art = findCatalogCard(name)?.imageUrl ?? null;
  return (
    <span
      className={className}
      aria-hidden="true"
      data-depth={depth}
      data-chain-source={chainSource}
      data-chain-top={chainTop ? "true" : undefined}
    >
      <CardImage
        src={art}
        sizes={sizes}
        fallback={<span className={styles.artFallback}>{name}</span>}
      />
    </span>
  );
}

export function ChainPanel({ seat, defs }: ChainPanelProps) {
  const position = useMainButtonPosition();
  const view = useView(seat);
  const items = view.chain.items;
  const count = items.length;
  // Phones only: the item list opens on demand (desktop always shows it).
  const [open, setOpen] = useState(false);

  const sheetId = useId();
  const pendingDecision = usePendingDecision(seat);
  const [showArrow, setShowArrow] = useState(true);
  const decisionPending = pendingDecision !== null;
  const over = view.status.kind === "finished";
  const opponentName = useOpponentName();
  const who = (player: Seat | null) =>
    player === null ? "None" : player === seat ? "You" : opponentName;
  const name = (id: CardInstanceId | null | undefined) => {
    const card = id ? view.cards[id] : undefined;
    return card ? (defs[card.defId]?.name ?? "Unknown card") : "Unknown card";
  };
  const sourceName = (item: ChainItem) => (item.sourceId ? name(item.sourceId) : "Game");
  const itemLabel = (item: ChainItem) =>
    item.kind === "ability"
      ? `${sourceName(item)} · ${item.origin === "triggered" ? "Triggered ability" : "Ability"}`
      : name(item.sourceId);
  const targetsOf = (item: ChainItem) => Object.values(item.frame?.targets ?? {}).flat();
  const newestFirst = [...items].reverse();
  const top = newestFirst[0];
  const under = newestFirst.slice(1, 3);
  const topName = top === undefined ? null : itemLabel(top);
  const priorityHolder = over ? null : view.chain.priority;
  const youAct = priorityHolder === seat || (view.showdown?.focus === seat && !over);

  return (
    <section
      className={styles.panel}
      aria-label="Chain"
      data-open={open}
      data-empty={count === 0 ? "true" : undefined}
      data-pending={decisionPending ? "true" : undefined}
      data-main-button={position}
    >
      <button
        type="button"
        className={styles.toggle}
        aria-label={open ? "Hide chain" : "Show chain"}
        aria-expanded={open}
        aria-controls={sheetId}
        onClick={() => setOpen(!open)}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          width="12"
          height="12"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
        >
          {open ? <path d="m6 9 6 6 6-6" /> : <path d="m6 15 6-6 6 6" />}
        </svg>
        <span className={styles.toggleText}>{open ? "Hide chain" : "Show chain"}</span>
      </button>
      {top !== undefined ? (
        <ItemArt
          name={sourceName(top)}
          sizes="36px"
          className={styles.summaryThumb}
          chainSource={top.kind === "card" ? top.id : undefined}
        />
      ) : null}
      <div className={styles.summary}>
        <h2 className={styles.heading}>
          Chain <span className={styles.count}>{count}</span>
        </h2>
        {topName !== null ? (
          decisionPending ? (
            <span className={styles.chip} data-testid="chain-chip">
              Top: {topName}
            </span>
          ) : (
            <span className={styles.summaryName}>{topName}</span>
          )
        ) : null}
        <div className={styles.states}>
          <p
            className={styles.state}
            aria-live="polite"
            data-testid="chain-state"
            data-closed={count > 0 ? "true" : undefined}
          >
            {count > 0 ? "Closed" : "Open"} · {view.showdown ? "Showdown" : "Neutral"}
          </p>
          <p
            className={styles.state}
            aria-live="polite"
            data-testid="chain-priority"
            data-you={youAct ? "true" : undefined}
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              width="10"
              height="10"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              className={styles.stateIcon}
            >
              {youAct ? (
                <>
                  <circle cx="12" cy="12" r="9" />
                  <path d="M12 7v5l3 2" />
                </>
              ) : (
                <path d="m5 12 5 5 9-10" />
              )}
            </svg>
            <span>Priority: {who(priorityHolder)}</span>
            {view.showdown && !over && (
              <span className={styles.focus}> · Focus: {who(view.showdown.focus)}</span>
            )}
          </p>
        </div>
      </div>
      <div className={styles.resolve}>
        <ChainAction seat={seat} place="chain" />
      </div>
      {top !== undefined ? (
        <div className={styles.stage} aria-hidden="true">
          <div className={styles.stageCards}>
            {under
              .slice()
              .reverse()
              .map((item, index) => (
                <ItemArt
                  key={item.id}
                  name={sourceName(item)}
                  sizes="211px"
                  className={`${styles.stageCard} ${styles.stageUnder}`}
                  depth={under.length - index}
                />
              ))}
            <ItemArt
              name={sourceName(top)}
              sizes="211px"
              className={styles.stageCard}
              chainSource={top.kind === "card" ? top.id : undefined}
              chainTop
            />
          </div>
          <div className={styles.stageText}>
            <strong>{topName}</strong>
            <span>
              {who(top.controller)}
              {targetsOf(top).length > 0
                ? ` → ${targetsOf(top)
                    .map((id) => name(id))
                    .join(", ")}`
                : ""}
            </span>
          </div>
        </div>
      ) : null}
      <div id={sheetId} className={styles.sheet}>
        {count > 0 ? (
          <ol aria-label="Chain items" className={styles.items}>
            {newestFirst.map((item, index) => {
              const targets = targetsOf(item);
              return (
                <li
                  key={item.id}
                  className={styles.item}
                  title={itemLabel(item)}
                  data-chain-source={item.kind === "card" ? item.id : undefined}
                >
                  {/* #725: the thumbnail is the View action of the item's card. */}
                  <ViewCardButton card={catalogPreview(sourceName(item))}>
                    <ItemArt name={sourceName(item)} sizes="36px" className={styles.thumb} />
                  </ViewCardButton>
                  <span className={styles.itemText}>
                    {index === 0 && <span className={styles.top}>Top</span>}
                    <strong className={styles.source}>{itemLabel(item)}</strong>
                    <span>Controller: {who(item.controller)}</span>
                    <span>
                      Targets: {targets.length ? targets.map((id) => name(id)).join(", ") : "None"}
                    </span>
                  </span>
                  {index === 0 && targets.length > 0 ? (
                    <button
                      type="button"
                      className={styles.targetButton}
                      aria-label={`Show target arrow for ${name(item.sourceId)}`}
                      aria-pressed={showArrow}
                      onClick={() => setShowArrow((show) => !show)}
                    >
                      <svg
                        aria-hidden="true"
                        viewBox="0 0 24 24"
                        width="14"
                        height="14"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                      >
                        <circle cx="12" cy="12" r="8" />
                        <circle cx="12" cy="12" r="1" />
                        <path d="M12 4v3M12 17v3M4 12h3M17 12h3" />
                      </svg>
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ol>
        ) : (
          <p className={styles.muted}>Nothing on the chain.</p>
        )}
      </div>
      <TargetArrow seat={seat} show={showArrow} />
    </section>
  );
}
