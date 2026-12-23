"use client";

/**
 * O host de decisões (#118): lê `usePendingDecision()` e, para o assento que
 * decide, mostra o painel do kind (`decisionPanels[kind]`); um kind sem
 * painel cai no `FallbackPanel`, que lista os `decide` legais, então qualquer
 * kind novo continua respondível. O outro assento vê só que está aguardando.
 * Os painéis montam a resposta, mas quem diz se ela vale é o engine
 * (`MatchController.check`): o confirmar só habilita quando ele aceita.
 */

import { useId, useState, type ComponentType, type CSSProperties, type ReactNode } from "react";
import {
  ASSIGN_COMBAT_DAMAGE,
  type CardDefinitionMap,
  type DecisionValue,
  type GameState,
  type PendingDecision,
  type Seat,
} from "@/lib/sim/engine";
import {
  decideIntentFor,
  decisionOffers,
  chooseNameInputLabel,
  chooseNameProblem,
  chooseNameQuestion,
  chooseOptionQuestion,
  describeAnswer,
  askingChainItem,
  describeItems,
  destinationPrompt,
  pendingTriggerOf,
  triggerEffect,
  distributeBounds,
  distributionLeft,
  distributionProblem,
  moveItem,
  objectBounds,
  objectNoun,
  objectsCounter,
  objectsProblem,
  earlierChoices,
  executionLabel,
  objectsPrompt,
  isWeaponmasterChoice,
  describeEquipmentOptions,
  objectsSource,
  ONLY_FRIENDLY_TARGETS_WARNING,
  peekInstruction,
  peekPrompt,
  locationLabel,
  modeBounds,
  modeInstruction,
  modeProblem,
  numberBounds,
  numberPayment,
  numberProblem,
  playerChoiceLabel,
  replacementOrderOptions,
  runeGroups,
  targetSides,
  targetSidesLabel,
  topOrBottomQuestion,
  withGroupCount,
  yesNoQuestion,
} from "@/lib/sim/client";
import {
  useDispatch,
  useLegalIntents,
  useMatchController,
  usePendingDecision,
  useView,
} from "@/lib/sim/client/react";
import { findCatalogCard } from "@/lib/sim/cards";
import { CardImage, RulesText, ViewCardButton } from "@/components/cards";
import { catalogPreview } from "@/components/cards/catalog-preview";
import { CombatDamagePanel } from "./CombatDamagePanel";
import { usePick } from "./pick-interaction";
import { decisionFromChain, offBoardOptions } from "./decision-layout";
import styles from "./decision.module.css";
import { useOpponentName } from "./opponent-name";
import { ShortcutKey } from "./ShortcutKey";
import { shortcutAriaKeys } from "./shortcuts";

export interface DecisionPanelProps {
  /** The seat that decides: the one the screen plays. */
  readonly seat: Seat;
  /** The pending decision as `seat` sees it (options included). */
  readonly decision: PendingDecision;
  readonly defs: CardDefinitionMap;
}

export type DecisionPanel = ComponentType<DecisionPanelProps>;

export interface DecisionHostProps {
  /** The seat the screen plays now ("you" in the texts, as in the hot-seat). */
  readonly seat: Seat;
  readonly defs: CardDefinitionMap;
  /** The panel of each kind; defaults to `decisionPanels`. */
  readonly panels?: Readonly<Record<string, DecisionPanel>>;
}

/** What the other seat waits for, per kind; "decide" otherwise. */
const WAITING_FOR: Readonly<Record<string, string>> = {
  [ASSIGN_COMBAT_DAMAGE]: "assign combat damage",
};

export function DecisionHost({ seat, defs, panels = decisionPanels }: DecisionHostProps) {
  const decision = usePendingDecision(seat);
  const opponentName = useOpponentName();
  if (decision === null) {
    return <p className={styles.muted}>No decision pending.</p>;
  }
  if (decision.seat !== seat) {
    return (
      <p className={styles.muted} role="status" data-testid="decision-waiting">
        Waiting for {opponentName} to {WAITING_FOR[decision.kind] ?? "decide"}.
      </p>
    );
  }
  const Panel = Object.hasOwn(panels, decision.kind) ? panels[decision.kind]! : FallbackPanel;
  // A key per decision: a new one never inherits the draft of the last.
  return <Panel key={decision.id} seat={seat} decision={decision} defs={defs} />;
}

/** Sends the `decide` for an answer; keeps the engine's rejection to show it. */
function useDecide(seat: Seat, decision: PendingDecision) {
  const controller = useMatchController();
  const intents = useLegalIntents(seat);
  const dispatch = useDispatch();
  const [error, setError] = useState<string | null>(null);
  const intentFor = (answer: DecisionValue) => decideIntentFor(intents, seat, decision.id, answer);
  return {
    error,
    /** Would the engine take this answer now? */
    accepts: (answer: DecisionValue) => controller.check(intentFor(answer)).ok,
    send: (answer: DecisionValue) => {
      const result = dispatch(intentFor(answer));
      setError(result.ok ? null : `Couldn't decide: ${result.error.message}`);
    },
  };
}

function ErrorLine({ error }: { error: string | null }) {
  return error ? (
    <p role="alert" className={styles.problem}>
      {error}
    </p>
  ) : null;
}

/** The key number of the Nth decision option (1–9), or undefined past nine. */
function optionNumber(index: number): number | undefined {
  const number = index + 1;
  return number <= 9 ? number : undefined;
}

/** The attributes that tie a direct option button to its number key. */
function optionAttributes(index: number): {
  readonly "data-shortcut-option"?: string;
  readonly "aria-keyshortcuts"?: string;
  readonly number?: number;
} {
  const number = optionNumber(index);
  return number === undefined
    ? {}
    : { "data-shortcut-option": String(number), "aria-keyshortcuts": String(number), number };
}

/** Enter confirms the open decision when its Confirm button is enabled. */
function confirmAttributes(): {
  readonly "data-shortcut": string;
  readonly "aria-keyshortcuts": string;
} {
  return { "data-shortcut": "confirm", "aria-keyshortcuts": shortcutAriaKeys("confirm") };
}

/**
 * #1093: marca o rodapé de ações do painel. Online, o modal fixa esse bloco
 * como footer sticky dentro do corpo rolável; nos demais contextos é só um
 * contêiner neutro.
 */
function DecisionFooter({ children }: { readonly children: ReactNode }) {
  return (
    <div data-decision-footer="" data-testid="decision-footer">
      {children}
    </div>
  );
}

/**
 * The card asking the decision: the resolving Chain item's source, with its
 * catalogue art, name and rules text, so the options are read in context.
 */
export function DecisionSource({
  seat,
  defs,
  decision,
}: {
  seat: Seat;
  defs: CardDefinitionMap;
  /** The `yesNo` it explains: a trigger names its own Chain item (#742). */
  decision?: PendingDecision;
}) {
  const view = useView(seat);
  // #1414: a replacement question shows the card that replaces the event.
  const replacement =
    decision?.params.replacement === true && typeof decision.params.replacementSource === "string"
      ? decision.params.replacementSource
      : null;
  const item = replacement === null ? askingChainItem(view, decision ?? null) : undefined;
  const sourceId = item?.sourceId ?? null;
  const card = sourceId !== null ? view.cards[sourceId] : undefined;
  const def = card === undefined ? undefined : defs[card.defId];
  const name = replacement ?? def?.name;
  if (name === undefined) return null;
  const printed = findCatalogCard(name);
  const rulesText = printed?.rulesText ?? [];
  return (
    <div className={styles.source} data-testid="decision-source">
      {/* #725: the art of the card asking is its View action. */}
      <ViewCardButton card={catalogPreview(name)}>
        <span className={styles.sourceArt}>
          <CardImage
            src={printed?.imageUrl ?? null}
            sizes="48px"
            fallback={<span className={styles.sourceFallback}>{name.slice(0, 1)}</span>}
          />
        </span>
      </ViewCardButton>
      <div className={styles.sourceText}>
        <p className={styles.sourceName}>{name}</p>
        {item?.kind === "ability" ? (
          <p className={styles.sourceMeta}>
            {item.origin === "triggered" ? "Triggered ability" : "Ability"}
          </p>
        ) : null}
        {rulesText.length > 0 ? <RulesText lines={rulesText} /> : null}
      </div>
    </div>
  );
}

/** "You may …": Yes (it may pay a cost) or No. */
export function YesNoPanel({ seat, decision, defs }: DecisionPanelProps) {
  const { accepts, send, error } = useDecide(seat, decision);
  const view = useView(seat);
  const canYes = accepts(true);
  const asking = decisionFromChain(view, decision) ? askingChainItem(view, decision) : undefined;
  const sourceId = asking?.sourceId ?? null;
  const sourceDef = sourceId == null ? undefined : defs[view.cards[sourceId]?.defId ?? ""];
  // #748: a card with two printed triggers names only the line that asks.
  const askingAbility = sourceDef?.abilities?.find(
    (ability) => ability.kind === "triggered" && ability.id === asking?.abilityId,
  );
  const printedLine = askingAbility?.kind === "triggered" ? askingAbility.printedLine : undefined;
  const questionSource =
    sourceDef === undefined
      ? undefined
      : {
          name: sourceDef.name,
          rulesText: findCatalogCard(sourceDef.name)?.rulesText ?? [],
          ...(printedLine === undefined ? {} : { printedLine }),
        };
  return (
    <div className={styles.panel} role="group" aria-label="Yes or no">
      {/* #578: the card of the resolving chain item that asks; #1414: the replacement card. */}
      {decisionFromChain(view, decision) || decision.params.replacement === true ? (
        <DecisionSource seat={seat} defs={defs} decision={decision} />
      ) : null}
      <p className={styles.lead}>{yesNoQuestion(decision, questionSource)}</p>
      {canYes ? null : <p className={styles.muted}>You can&apos;t do it now.</p>}
      <div className={styles.actions} data-decision-footer="" data-testid="decision-footer">
        <button
          type="button"
          className={styles.primary}
          data-cued="true"
          data-shortcut-option="1"
          aria-keyshortcuts="1"
          disabled={!canYes}
          onClick={() => send(true)}
        >
          Yes
          <ShortcutKey shortcut="option" option={1} />
        </button>
        <button
          type="button"
          className={styles.secondary}
          data-shortcut-option="2"
          aria-keyshortcuts="2"
          onClick={() => send(false)}
        >
          No
          <ShortcutKey shortcut="option" option={2} />
        </button>
      </div>
      <ErrorLine error={error} />
    </div>
  );
}

/**
 * 372: several replacement effects apply to the same event and you decide the
 * order. One button per effect: the one you pick applies first, and the others
 * apply after it if they still apply.
 */
export function ReplacementOrderPanel({ seat, decision }: DecisionPanelProps) {
  const { send, error } = useDecide(seat, decision);
  const options = replacementOrderOptions(decision) ?? [];
  return (
    <div className={styles.panel} role="group" aria-label="Replacement order">
      <p className={styles.lead}>Choose which replacement effect applies first.</p>
      <p className={styles.muted}>The others apply after it, if they still apply.</p>
      <ul className={styles.options}>
        {options.map((option, index) => {
          const optionAttr = optionAttributes(index);
          return (
            <li key={option.answer[0]}>
              <button
                type="button"
                className={styles.secondary}
                data-shortcut-option={optionAttr["data-shortcut-option"]}
                aria-keyshortcuts={optionAttr["aria-keyshortcuts"]}
                onClick={() => send(option.answer)}
              >
                {option.label}
                {optionAttr.number === undefined ? null : (
                  <ShortcutKey shortcut="option" option={optionAttr.number} />
                )}
              </button>
            </li>
          );
        })}
      </ul>
      <ErrorLine error={error} />
    </div>
  );
}

/** A `chooseMode` is either the order of replacement effects (372) or a card's modes. */
export function ChooseModePanel(props: DecisionPanelProps) {
  return replacementOrderOptions(props.decision) === null ? (
    <ModesPanel {...props} />
  ) : (
    <ReplacementOrderPanel {...props} />
  );
}

/** "Choose one —" (or n, or up to n): the modes as toggles, or counters when a mode may repeat. */
function ModesPanel({ seat, decision }: DecisionPanelProps) {
  const { accepts, send, error } = useDecide(seat, decision);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const bounds = modeBounds(decision);
  const modes = decision.options.filter((option): option is string => typeof option === "string");
  const answer = modes.flatMap((mode) => Array<string>(counts[mode] ?? 0).fill(mode));
  const problem = modeProblem(answer.length, bounds);
  const ready = problem === null && accepts(answer);
  const label = (index: number) => `Mode ${index + 1}`;
  const set = (mode: string, value: number) => setCounts({ ...counts, [mode]: Math.max(0, value) });
  return (
    <form
      className={styles.panel}
      aria-label="Choose modes"
      onSubmit={(event) => {
        event.preventDefault();
        if (ready) send(answer);
      }}
    >
      <p className={styles.lead}>{modeInstruction(bounds, executionLabel(decision))}</p>
      <ul className={styles.options}>
        {modes.map((mode, index) =>
          bounds.repeat ? (
            <li key={mode} className={styles.row}>
              <span className={styles.name}>{label(index)}</span>
              <Stepper
                name={label(index)}
                value={counts[mode] ?? 0}
                min={0}
                max={bounds.max}
                onChange={(value) => set(mode, value ?? 0)}
              />
            </li>
          ) : (
            <li key={mode}>
              <button
                type="button"
                className={styles.toggle}
                aria-pressed={(counts[mode] ?? 0) > 0}
                aria-keyshortcuts={optionNumber(index)?.toString()}
                data-shortcut-option={optionNumber(index)?.toString()}
                onClick={() => set(mode, (counts[mode] ?? 0) > 0 ? 0 : 1)}
              >
                {label(index)}
                {optionNumber(index) === undefined ? null : (
                  <ShortcutKey shortcut="option" option={optionNumber(index)} />
                )}
              </button>
            </li>
          ),
        )}
      </ul>
      <p className={styles.muted} role="status">
        {problem === null ? "Ready to confirm." : `${answer.length} chosen.`}
      </p>
      <DecisionFooter>
        <button
          type="submit"
          className={styles.primary}
          data-cued="true"
          data-shortcut="confirm"
          aria-keyshortcuts={shortcutAriaKeys("confirm")}
          disabled={!ready}
        >
          Confirm
          <ShortcutKey shortcut="confirm" />
        </button>
      </DecisionFooter>
      <ErrorLine error={error} />
    </form>
  );
}

/** A whole number in a range ("pay any amount"). */
export function ChooseNumberPanel({ seat, decision }: DecisionPanelProps) {
  const { accepts, send, error } = useDecide(seat, decision);
  const bounds = numberBounds(decision);
  const [value, setValue] = useState<number | null>(bounds.min);
  const problem = numberProblem(value, bounds);
  const ready = problem === null && value !== null && accepts(value);
  const payment = problem === null && value !== null ? numberPayment(decision, value) : null;
  return (
    <form
      className={styles.panel}
      aria-label="Choose a number"
      onSubmit={(event) => {
        event.preventDefault();
        if (ready) send(value);
      }}
    >
      <p className={styles.lead}>
        Choose a number from {bounds.min} to {bounds.max}.
      </p>
      <div className={styles.row}>
        <span className={styles.name}>Amount</span>
        <Stepper
          name="Amount"
          value={value}
          min={bounds.min}
          max={bounds.max}
          onChange={setValue}
        />
      </div>
      {payment === null ? null : <p className={styles.muted}>{payment}</p>}
      <p
        className={problem === null ? styles.muted : styles.problem}
        role="status"
        data-testid="number-problem"
      >
        {problem ?? "Ready to confirm."}
      </p>
      <DecisionFooter>
        <button
          type="submit"
          className={styles.primary}
          data-cued="true"
          {...confirmAttributes()}
          disabled={!ready}
        >
          Confirm
          <ShortcutKey shortcut="confirm" />
        </button>
      </DecisionFooter>
      <ErrorLine error={error} />
    </form>
  );
}

/**
 * `chooseObjects` (targets, "up to N", "any number"): the eligible objects are
 * buttons on the table itself (`PickProvider`, `PickCard`) and in this list,
 * which is the way in for the keyboard and for objects the table doesn't show.
 */
export function ChooseObjectsPanel({ seat, decision, defs }: DecisionPanelProps) {
  const { accepts, send, error } = useDecide(seat, decision);
  const view = useView(seat);
  const pick = usePick();
  // Without a provider (a bare host) the selection is the panel's own.
  const [local, setLocal] = useState<readonly string[]>([]);
  const bounds = objectBounds(decision);
  const selected = pick?.decisionId === decision.id ? pick.selected : local;
  // #579: a play's single target is one tap, in the list as on the table.
  const oneTap = pick?.decisionId === decision.id && pick.confirmsOnTap;
  const toggle = (id: string) => {
    if (pick?.decisionId === decision.id) return oneTap ? pick.tap(id) : pick.toggle(id);
    setLocal(
      selected.includes(id)
        ? selected.filter((other) => other !== id)
        : selected.length < bounds.max
          ? [...selected, id]
          : selected,
    );
  };
  const options = decision.options.filter((option): option is string => typeof option === "string");
  // #762: a Weaponmaster choice says where each Equipment is and whether it is equipped.
  const names = isWeaponmasterChoice(view, decision)
    ? describeEquipmentOptions(view, defs, options, seat)
    : describeItems(view, defs, options);
  // #640: runes list one row per type with its count; any rune of a type answers the same.
  const groups = runeGroups(view, defs, options);
  const select = (next: readonly string[]) => {
    if (pick?.decisionId !== decision.id) return setLocal(next);
    // Removals first, so the additions never meet the max.
    for (const id of selected) if (!next.includes(id)) pick.toggle(id);
    for (const id of next) if (!selected.includes(id)) pick.toggle(id);
  };
  // A card off the board (the top of a deck) shows its art under its printed name.
  const peekName = (id: string, fallback: string) => {
    const card = (view.cards as Readonly<Record<string, { defId: string } | undefined>>)[id];
    return card ? (defs[card.defId]?.name ?? fallback) : fallback;
  };
  const problem = objectsProblem(selected.length, bounds);
  const ready = problem === null && accepts([...selected]);
  // #474: cards the table doesn't show (the top of a deck) are laid out large,
  // in a row, in the sheet that drops from the top.
  const offBoard = offBoardOptions(view, decision);
  // #735: a target choice counts friendly and enemy legal targets, and warns
  // when every legal target belongs to the deciding seat.
  const sides = offBoard ? null : targetSides(view, defs, decision);
  // #639: the heading names the card and what it does to the objects.
  const lead = offBoard
    ? peekLead(view, defs, decision, bounds, seat)
    : objectsPrompt(
        decision,
        bounds,
        objectsSource(view, defs, decision),
        objectNoun(view, defs, options),
        { view },
      );
  // #533: on a phone the table is where the objects are chosen; the list folds
  // behind a toggle so the sheet stays a bar under the table.
  const [listOpen, setListOpen] = useState(false);
  const listId = useId();
  const earlier = earlierChoices(decision, (id) => peekName(id, "Unknown card"));
  return (
    <form
      className={styles.panel}
      aria-label="Choose objects"
      data-off-board={offBoard ? "true" : undefined}
      data-on-table={offBoard ? undefined : "true"}
      data-only-friendly={sides?.onlyFriendly ? "true" : undefined}
      onSubmit={(event) => {
        event.preventDefault();
        if (ready) send([...selected]);
      }}
    >
      <div className={offBoard ? styles.peekBar : styles.panel}>
        <p className={styles.lead} data-testid="objects-lead">
          {lead}
          {sides !== null ? (
            <>
              {" "}
              <span className={styles.sides} data-testid="target-sides">
                {targetSidesLabel(sides)}
              </span>
              {sides.onlyFriendly ? (
                <>
                  {" "}
                  <strong className={styles.targetWarning} data-testid="friendly-target-warning">
                    {ONLY_FRIENDLY_TARGETS_WARNING}
                  </strong>
                </>
              ) : null}
            </>
          ) : null}
        </p>
        {earlier === null ? null : (
          <p className={styles.muted} data-testid="objects-earlier">
            {earlier}
          </p>
        )}
        {offBoard ? null : (
          <p className={`${styles.muted} ${styles.tableHint}`} data-objects-hint="">
            Tap them on the table or in the list.
          </p>
        )}
        {offBoard ? (
          <p className={styles.muted} role="status" data-testid="objects-counter">
            {objectsCounter(selected.length, bounds)}
          </p>
        ) : null}
        {offBoard ? (
          <button
            type="submit"
            className={styles.primary}
            data-cued="true"
            {...confirmAttributes()}
            disabled={!ready}
          >
            Confirm
            <ShortcutKey shortcut="confirm" />
          </button>
        ) : null}
      </div>
      <ul
        id={listId}
        className={offBoard ? styles.peekCards : styles.options}
        aria-label={offBoard ? "Looked cards" : undefined}
        data-folded={offBoard || listOpen ? undefined : "true"}
        style={offBoard ? ({ "--peek-count": options.length } as CSSProperties) : undefined}
      >
        {!offBoard && groups
          ? groups.map((group) => {
              const count = group.ids.filter((id) => selected.includes(id)).length;
              const room = count + Math.max(0, bounds.max - selected.length);
              const max = Math.min(group.ids.length, room);
              const set = (value: number) =>
                select(withGroupCount(selected, group, value, bounds.max));
              return (
                <li
                  key={group.key}
                  className={`${styles.row} ${styles.stepper} ${styles.groupRow}`}
                  data-rune-group={group.key}
                >
                  <button
                    type="button"
                    aria-label={`Less: ${group.label}`}
                    disabled={count <= 0}
                    onClick={() => set(count - 1)}
                  >
                    −
                  </button>
                  <span className={styles.groupName}>
                    <span className={styles.name} data-group-name="">
                      {group.label}
                    </span>
                    <span
                      className={styles.muted}
                      data-group-count=""
                      aria-label={`${group.label}: ${count} of ${group.ids.length} chosen`}
                    >
                      {count} of {group.ids.length}
                    </span>
                  </span>
                  <button
                    type="button"
                    aria-label={`More: ${group.label}`}
                    disabled={count >= max}
                    onClick={() => set(count + 1)}
                  >
                    +
                  </button>
                </li>
              );
            })
          : null}
        {(!offBoard && groups ? [] : options).map((id, index) => {
          const chosen = selected.includes(id);
          const name = names[id] ?? id;
          const optionAttr = optionAttributes(index);
          return (
            <li key={id}>
              <button
                type="button"
                className={offBoard ? styles.peekCard : styles.toggle}
                aria-pressed={chosen}
                aria-label={offBoard ? name : undefined}
                data-shortcut-option={optionAttr["data-shortcut-option"]}
                aria-keyshortcuts={optionAttr["aria-keyshortcuts"]}
                disabled={!chosen && selected.length >= bounds.max}
                onClick={() => toggle(id)}
              >
                {offBoard ? <PeekArt name={peekName(id, name)} /> : name}
                {offBoard ? (
                  <span className={styles.peekTag} aria-hidden="true">
                    {chosen ? "Selected" : "Select"}
                  </span>
                ) : null}
                {optionAttr.number === undefined ? null : (
                  <ShortcutKey
                    shortcut="option"
                    option={optionAttr.number}
                    className={offBoard ? styles.peekKey : undefined}
                  />
                )}
              </button>
              {offBoard ? (
                <ViewCardButton
                  card={catalogPreview(peekName(id, name))}
                  className={styles.peekView}
                />
              ) : null}
            </li>
          );
        })}
      </ul>
      {offBoard || (oneTap && selected.length === 0) ? null : (
        <>
          <p
            className={`${styles.muted} ${styles.objectsCount}`}
            role="status"
            data-testid="objects-counter"
          >
            {objectsCounter(selected.length, bounds)}
          </p>
          <div
            className={styles.objectsActions}
            data-decision-footer=""
            data-testid="decision-footer"
          >
            <button
              type="button"
              className={`${styles.secondary} ${styles.listToggle}`}
              aria-expanded={listOpen}
              aria-controls={listId}
              onClick={() => setListOpen((open) => !open)}
            >
              {listOpen ? "Hide list" : "List"}
            </button>
            <button
              type="submit"
              className={styles.primary}
              data-cued="true"
              {...confirmAttributes()}
              disabled={!ready}
            >
              Confirm
              <ShortcutKey shortcut="confirm" />
            </button>
          </div>
        </>
      )}
      <ErrorLine error={error} />
    </form>
  );
}

/** The peek's heading: the resolving card's name, what it does and whose deck was looked at. */
function peekLead(
  view: GameState,
  defs: CardDefinitionMap,
  decision: PendingDecision,
  bounds: ReturnType<typeof objectBounds>,
  seat: Seat,
): string {
  const source = objectsSource(view, defs, decision);
  const first = decision.options.find((option): option is string => typeof option === "string");
  const yours =
    first !== undefined && (view.players[seat].mainDeck as readonly string[]).includes(first);
  const deck = yours ? "yours" : "opponent's";
  return peekPrompt(decision, bounds, source, deck) ?? peekInstruction(bounds, source, deck);
}

/** A looked-at card's printed art, or its name on a plain face. */
function PeekArt({ name }: { name: string }) {
  const art = findCatalogCard(name)?.imageUrl ?? null;
  return (
    <span className={styles.peekArt}>
      <CardImage
        src={art}
        sizes="(max-width: 899.98px) 100px, 220px"
        fallback={<span className={styles.peekFallback}>{name}</span>}
      />
    </span>
  );
}

/** `chooseLocation`: a Move destination (Base or a battlefield). */
export function ChooseLocationPanel({ seat, decision, defs }: DecisionPanelProps) {
  const { accepts, send, error } = useDecide(seat, decision);
  const view = useView(seat);
  const battlefields = view.battlefields.map((bf) => ({
    id: bf.card,
    name: defs[view.cards[bf.card]?.defId ?? ""]?.name ?? "Battlefield",
  }));
  const options = decision.options.filter((option): option is string => typeof option === "string");
  return (
    <div className={styles.panel} role="group" aria-label="Choose a location">
      <p className={styles.lead}>
        {destinationPrompt(view, defs, decision) ?? "Choose a location"}.
      </p>
      <ul className={styles.options}>
        {options.map((option, index) => {
          const label = locationLabel(option, battlefields);
          const canChoose = accepts(option);
          const optionAttr = optionAttributes(index);
          return (
            <li key={option}>
              <button
                type="button"
                className={styles.secondary}
                data-shortcut-option={optionAttr["data-shortcut-option"]}
                aria-keyshortcuts={optionAttr["aria-keyshortcuts"]}
                disabled={!canChoose}
                onClick={() => send(option)}
              >
                {label}
                {optionAttr.number === undefined ? null : (
                  <ShortcutKey shortcut="option" option={optionAttr.number} />
                )}
              </button>
            </li>
          );
        })}
      </ul>
      <ErrorLine error={error} />
    </div>
  );
}

/** `orderItems` (triggers, cards to the bottom of the deck): a list to rearrange. */
export function OrderItemsPanel({ seat, decision, defs }: DecisionPanelProps) {
  const { accepts, send, error } = useDecide(seat, decision);
  const view = useView(seat);
  const items = decision.options.filter((option): option is string => typeof option === "string");
  const [order, setOrder] = useState<readonly string[]>(items);
  const [dragging, setDragging] = useState<number | null>(null);
  const names = describeItems(view, defs, items);
  const ready = accepts([...order]);
  const move = (from: number, to: number) => setOrder(moveItem(order, from, to));
  // #742: a pending trigger says what it does; the Chain resolves the last one placed first.
  const effects = Object.fromEntries(
    items.map((id) => {
      const trigger = pendingTriggerOf(view, id);
      if (trigger === undefined) return [id, null];
      if (trigger.reflexive !== undefined) {
        const label = trigger.reflexive.label;
        return [id, label === undefined ? null : { text: label, optional: false }];
      }
      const source = view.cards[trigger.sourceId];
      const name = defs[source?.defId ?? trigger.defId]?.name ?? "";
      return [
        id,
        triggerEffect(
          trigger.abilityId,
          findCatalogCard(name)?.rulesText ?? [],
          trigger.printedLine,
        ),
      ];
    }),
  );
  const ofTriggers = items.some((id) => pendingTriggerOf(view, id) !== undefined);
  return (
    <form
      className={styles.panel}
      aria-label="Order items"
      onSubmit={(event) => {
        event.preventDefault();
        if (ready) send([...order]);
      }}
    >
      <p className={styles.lead}>Put the items in order.</p>
      <p className={styles.muted}>
        {ofTriggers
          ? "The first in the list goes on the Chain first, so it resolves last."
          : "The first in the list is placed first."}
      </p>
      <ol className={styles.options} aria-label="Items in order">
        {order.map((id, index) => (
          <li
            key={id}
            className={styles.row}
            draggable
            data-dragging={dragging === index || undefined}
            onDragStart={(event) => {
              event.dataTransfer.effectAllowed = "move";
              event.dataTransfer.setData("text/plain", id);
              setDragging(index);
            }}
            onDragOver={(event) => {
              if (dragging !== null) event.preventDefault();
            }}
            onDrop={(event) => {
              event.preventDefault();
              if (dragging !== null) move(dragging, index);
              setDragging(null);
            }}
            onDragEnd={() => setDragging(null)}
          >
            <span className={styles.name}>
              <span className={styles.position}>{index + 1}</span> {names[id]}
              {effects[id]?.text ? (
                <span className={styles.effect} data-testid="order-effect">
                  {effects[id]!.optional ? "You may: " : null}
                  {effects[id]!.text}
                </span>
              ) : null}
            </span>
            <span className={styles.reorder}>
              <button
                type="button"
                aria-label={`Move ${names[id]} up`}
                disabled={index === 0}
                onClick={() => move(index, index - 1)}
              >
                ↑
              </button>
              <button
                type="button"
                aria-label={`Move ${names[id]} down`}
                disabled={index === order.length - 1}
                onClick={() => move(index, index + 1)}
              >
                ↓
              </button>
            </span>
          </li>
        ))}
      </ol>
      <DecisionFooter>
        <button
          type="submit"
          className={styles.primary}
          data-cued="true"
          {...confirmAttributes()}
          disabled={!ready}
        >
          Confirm order
          <ShortcutKey shortcut="confirm" />
        </button>
      </DecisionFooter>
      <ErrorLine error={error} />
    </form>
  );
}

/** `distribute` (split damage): a − / + per target and what is left to assign. */
export function DistributePanel({ seat, decision, defs }: DecisionPanelProps) {
  const { accepts, send, error } = useDecide(seat, decision);
  const view = useView(seat);
  const bounds = distributeBounds(decision);
  const targets = decision.options.filter((option): option is string => typeof option === "string");
  const names = describeItems(view, defs, targets);
  const [amounts, setAmounts] = useState<Record<string, number>>(() =>
    Object.fromEntries(targets.map((id) => [id, bounds.minEach])),
  );
  const left = distributionLeft(targets, amounts, bounds);
  const problem = distributionProblem(targets, amounts, bounds);
  const ready = problem === null && accepts(amounts);
  return (
    <form
      className={styles.panel}
      aria-label="Distribute"
      onSubmit={(event) => {
        event.preventDefault();
        if (ready) send(amounts);
      }}
    >
      <p className={styles.lead}>Split {bounds.total} among the targets.</p>
      <ul className={styles.options}>
        {targets.map((id) => (
          <li key={id} className={styles.row}>
            <span className={styles.name}>{names[id]}</span>
            <Stepper
              name={names[id]!}
              value={amounts[id] ?? bounds.minEach}
              min={bounds.minEach}
              max={bounds.total}
              onChange={(value) => setAmounts({ ...amounts, [id]: value ?? bounds.minEach })}
            />
          </li>
        ))}
      </ul>
      <p
        className={problem === null ? styles.muted : styles.problem}
        role="status"
        data-testid="distribute-left"
      >
        {problem === null ? "Ready to confirm." : `${problem} (${left} left)`}
      </p>
      <DecisionFooter>
        <button
          type="submit"
          className={styles.primary}
          data-cued="true"
          {...confirmAttributes()}
          disabled={!ready}
        >
          Confirm
          <ShortcutKey shortcut="confirm" />
        </button>
      </DecisionFooter>
      <ErrorLine error={error} />
    </form>
  );
}

/** − / number / + at 44px; typing may leave the range (the panel says so). */
function Stepper({
  name,
  value,
  min,
  max,
  onChange,
}: {
  name: string;
  value: number | null;
  min: number;
  max: number;
  onChange: (value: number | null) => void;
}) {
  const current = value ?? min;
  return (
    <div className={styles.stepper}>
      <button
        type="button"
        aria-label={`Less: ${name}`}
        disabled={current <= min}
        onClick={() => onChange(Math.max(min, Math.min(max, current - 1)))}
      >
        −
      </button>
      <input
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        value={value ?? ""}
        aria-label={name}
        onChange={(event) => {
          const parsed = Number(event.target.value);
          onChange(event.target.value === "" || Number.isNaN(parsed) ? null : parsed);
        }}
      />
      <button
        type="button"
        aria-label={`More: ${name}`}
        disabled={current >= max}
        onClick={() => onChange(Math.min(max, Math.max(min, current + 1)))}
      >
        +
      </button>
    </div>
  );
}

/** Any kind without its own panel: one button per legal answer the engine offers. */
export function FallbackPanel({ seat, decision, defs }: DecisionPanelProps) {
  const { send, error } = useDecide(seat, decision);
  const view = useView(seat);
  const offers = decisionOffers(useLegalIntents(seat), decision.id);
  const nameOf = (id: string) => {
    const card = view.cards[id as keyof typeof view.cards];
    return card ? (defs[card.defId]?.name ?? null) : null;
  };
  return (
    <div className={styles.panel} role="group" aria-label="Choose an option">
      <p className={styles.lead}>Choose an option.</p>
      {offers.length === 0 ? (
        <p className={styles.muted}>No option can be chosen now.</p>
      ) : (
        <ul className={styles.options}>
          {offers.map((offer, index) => {
            const text = describeAnswer(offer.answer as DecisionValue, nameOf);
            const optionAttr = optionAttributes(index);
            return (
              <li key={JSON.stringify(offer.answer)}>
                <button
                  type="button"
                  className={styles.secondary}
                  data-shortcut-option={optionAttr["data-shortcut-option"]}
                  aria-keyshortcuts={optionAttr["aria-keyshortcuts"]}
                  onClick={() => send(offer.answer as DecisionValue)}
                >
                  {text}
                  {optionAttr.number === undefined ? null : (
                    <ShortcutKey shortcut="option" option={optionAttr.number} />
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <ErrorLine error={error} />
    </div>
  );
}

/** `chooseTopOrBottom`: the card goes on the top or the bottom of the Main Deck. */
export function ChooseTopOrBottomPanel({ seat, decision, defs }: DecisionPanelProps) {
  const { send, error } = useDecide(seat, decision);
  const options = decision.options.filter((option): option is string => typeof option === "string");
  return (
    <div className={styles.panel} role="group" aria-label="Top or bottom">
      <DecisionSource seat={seat} defs={defs} />
      <p className={styles.lead}>{topOrBottomQuestion}</p>
      <ul className={styles.choices}>
        {options.map((option, index) => {
          const optionAttr = optionAttributes(index);
          return (
            <li key={option}>
              <button
                type="button"
                className={styles.secondary}
                data-shortcut-option={optionAttr["data-shortcut-option"]}
                aria-keyshortcuts={optionAttr["aria-keyshortcuts"]}
                onClick={() => send(option)}
              >
                {option}
                {optionAttr.number === undefined ? null : (
                  <ShortcutKey shortcut="option" option={optionAttr.number} />
                )}
              </button>
            </li>
          );
        })}
      </ul>
      <ErrorLine error={error} />
    </div>
  );
}

/** `chooseOption`: pick one of the options named by the effect ("Cards or Runes"). */
export function ChooseOptionPanel({ seat, decision, defs }: DecisionPanelProps) {
  const { accepts, send, error } = useDecide(seat, decision);
  const options = decision.options.filter((option): option is string => typeof option === "string");
  return (
    <div className={styles.panel} role="group" aria-label="Choose an option">
      <DecisionSource seat={seat} defs={defs} />
      <p className={styles.lead}>{chooseOptionQuestion(decision)}</p>
      <ul className={styles.choices}>
        {options.map((option, index) => {
          const optionAttr = optionAttributes(index);
          return (
            <li key={option}>
              <button
                type="button"
                className={styles.secondary}
                data-shortcut-option={optionAttr["data-shortcut-option"]}
                aria-keyshortcuts={optionAttr["aria-keyshortcuts"]}
                disabled={!accepts(option)}
                onClick={() => send(option)}
              >
                {option}
                {optionAttr.number === undefined ? null : (
                  <ShortcutKey shortcut="option" option={optionAttr.number} />
                )}
              </button>
            </li>
          );
        })}
      </ul>
      <ErrorLine error={error} />
    </div>
  );
}

/** `choosePlayer`: the seats relative to the deciding player ("You" / "Opponent" or "Bot"). */
export function ChoosePlayerPanel({ seat, decision, defs }: DecisionPanelProps) {
  const { accepts, send, error } = useDecide(seat, decision);
  const opponentName = useOpponentName();
  const options = decision.options.filter((option): option is string => typeof option === "string");
  return (
    <div className={styles.panel} role="group" aria-label="Choose a player">
      <DecisionSource seat={seat} defs={defs} />
      <p className={styles.lead}>Choose a player.</p>
      <ul className={styles.choices}>
        {options.map((option, index) => {
          const optionAttr = optionAttributes(index);
          return (
            <li key={option}>
              <button
                type="button"
                className={styles.secondary}
                data-shortcut-option={optionAttr["data-shortcut-option"]}
                aria-keyshortcuts={optionAttr["aria-keyshortcuts"]}
                disabled={!accepts(option)}
                onClick={() => send(option)}
              >
                {playerChoiceLabel(option, seat, opponentName)}
                {optionAttr.number === undefined ? null : (
                  <ShortcutKey shortcut="option" option={optionAttr.number} />
                )}
              </button>
            </li>
          );
        })}
      </ul>
      <ErrorLine error={error} />
    </div>
  );
}

/** `chooseName`: buttons for fixed options, or a free text input for a name. */
export function ChooseNamePanel({ seat, decision }: DecisionPanelProps) {
  const { accepts, send, error } = useDecide(seat, decision);
  const [value, setValue] = useState("");
  const options = decision.options.filter((option): option is string => typeof option === "string");
  const typed = value.trim();
  const problem = options.length === 0 ? chooseNameProblem(value) : null;
  const canSend = options.length === 0 && problem === null && accepts(typed);
  if (options.length > 0) {
    return (
      <div className={styles.panel} role="group" aria-label={chooseNameQuestion(decision)}>
        <p className={styles.lead}>{chooseNameQuestion(decision)}</p>
        <ul className={styles.options}>
          {options.map((option, index) => {
            const optionAttr = optionAttributes(index);
            return (
              <li key={option}>
                <button
                  type="button"
                  className={styles.secondary}
                  data-shortcut-option={optionAttr["data-shortcut-option"]}
                  aria-keyshortcuts={optionAttr["aria-keyshortcuts"]}
                  onClick={() => send(option)}
                >
                  {option}
                  {optionAttr.number === undefined ? null : (
                    <ShortcutKey shortcut="option" option={optionAttr.number} />
                  )}
                </button>
              </li>
            );
          })}
        </ul>
        <ErrorLine error={error} />
      </div>
    );
  }
  return (
    <form
      className={styles.panel}
      aria-label={chooseNameQuestion(decision)}
      onSubmit={(event) => {
        event.preventDefault();
        if (canSend) send(typed);
      }}
    >
      <p className={styles.lead}>{chooseNameQuestion(decision)}</p>
      <input
        className={styles.nameInput}
        aria-label={chooseNameInputLabel(decision)}
        value={value}
        autoComplete="off"
        onChange={(event) => setValue(event.target.value)}
      />
      {value !== "" && problem !== null ? (
        <p className={styles.problem} data-testid="name-problem">
          {problem}
        </p>
      ) : null}
      <DecisionFooter>
        <button
          type="submit"
          className={styles.primary}
          data-cued="true"
          {...confirmAttributes()}
          disabled={!canSend}
        >
          Confirm
          <ShortcutKey shortcut="confirm" />
        </button>
      </DecisionFooter>
      <ErrorLine error={error} />
    </form>
  );
}

function CombatDamageDecision({ seat, defs }: DecisionPanelProps) {
  return <CombatDamagePanel seat={seat} defs={defs} />;
}

/** The panel of each decision kind; the rest fall back to the list of legal answers. */
export const decisionPanels: Readonly<Record<string, DecisionPanel>> = Object.freeze({
  yesNo: YesNoPanel,
  chooseMode: ChooseModePanel,
  chooseNumber: ChooseNumberPanel,
  chooseObjects: ChooseObjectsPanel,
  orderItems: OrderItemsPanel,
  distribute: DistributePanel,
  chooseLocation: ChooseLocationPanel,
  chooseName: ChooseNamePanel,
  chooseTopOrBottom: ChooseTopOrBottomPanel,
  chooseOption: ChooseOptionPanel,
  choosePlayer: ChoosePlayerPanel,
  [ASSIGN_COMBAT_DAMAGE]: CombatDamageDecision,
});
