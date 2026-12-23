"use client";

/**
 * Onde a ação principal fica no desktop (#1294): na posição Center, uma faixa
 * de 56px entre os battlefields e a zona do jogador, na largura da coluna do
 * meio. Três colunas: contexto à esquerda, o botão de 200x48 no centro exato
 * da coluna, o que vem depois à direita. A carta do topo da Chain é sempre a
 * miniatura 36x50 da faixa; a carta grande fica no painel lateral (#1445).
 *
 * O botão é o mesmo `ChainAction` (place="band") e não há regra nova: os
 * textos e estados vêm de `useMainAction`, dos intents legais e da decisão
 * pendente. Tudo em inglês, com o vocabulário do jogo.
 */

import { useMemo } from "react";
import type { CardDefinitionMap, GameState, PendingDecision, Seat } from "@/lib/sim/engine";
import {
  askingChainItem,
  chooseNameQuestion,
  chooseOptionQuestion,
  destinationPrompt,
  locationLabel,
  modeBounds,
  executionLabel,
  modeInstruction,
  moveSummary,
  numberBounds,
  objectBounds,
  objectNoun,
  objectsPrompt,
  objectsSource,
  playerChoiceLabel,
  topOrBottomQuestion,
  yesNoQuestion,
  type TableView,
} from "@/lib/sim/client";
import { useLegalIntents, usePendingDecision, useView } from "@/lib/sim/client/react";
import { findCatalogCard, TOKEN_DEFINITIONS } from "@/lib/sim/cards";
import { rulesTextToPlain } from "@/lib/sim/cards/rules-text";
import { CardImage, ViewCardButton } from "@/components/cards";
import { RulesInline } from "@/components/cards/RulesText";
import { catalogPreview } from "@/components/cards/catalog-preview";
import { useOpponentName } from "./opponent-name";
import { useSeatPlate } from "./player-names";
import { useMainAction } from "./ChainPanel";
import { ChainAction } from "./ChainPanel";
import styles from "./main-action-band.module.css";

export interface MainActionBandProps {
  readonly seat: Seat;
  readonly defs: CardDefinitionMap;
  readonly table: TableView;
}

/** The card asking the decision, when the decider can see it: never a hidden card. */
export function decisionSourceName(
  view: Pick<GameState, "cards" | "chain" | "pendingTriggers">,
  defs: CardDefinitionMap,
  decision: PendingDecision,
): string | null {
  // A replacement names its own source; the Chain holds the event's cause, not the replacement.
  if (decision.params.replacement === true) {
    return typeof decision.params.replacementSource === "string"
      ? decision.params.replacementSource
      : null;
  }
  const nameOf = (id: unknown): string | null => {
    if (typeof id !== "string") return null;
    const card = view.cards[id as keyof typeof view.cards];
    return card === undefined ? null : (defs[card.defId]?.name ?? null);
  };
  if (typeof decision.params.source === "string") return nameOf(decision.params.source);
  const item = askingChainItem(view, decision);
  return item === undefined ? null : nameOf(item.sourceId);
}

/** The collapsed bar's question: drops a leading "Card name: " already shown as the title. */
export function decisionCollapsedQuestion(title: string, question: string): string {
  const prefix = `${title}: `;
  if (!question.startsWith(prefix)) return question;
  const rest = question.slice(prefix.length);
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}

/**
 * "Tentacle 1 of 2": when several units are played in turn, which one this
 * Location question is about. Null for one token or any other decision.
 */
export function decisionTokenStep(
  defs: CardDefinitionMap,
  decision: PendingDecision,
): string | null {
  if (decision.kind !== "chooseLocation" || decision.params.play !== true) return null;
  const token = typeof decision.params.token === "string" ? decision.params.token : null;
  const index = typeof decision.params.tokenIndex === "number" ? decision.params.tokenIndex : null;
  const total = typeof decision.params.tokenTotal === "number" ? decision.params.tokenTotal : null;
  if (token === null || index === null || total === null || total <= 1) return null;
  const name =
    defs[token]?.name ??
    (Object.hasOwn(TOKEN_DEFINITIONS, token) ? TOKEN_DEFINITIONS[token]?.name : undefined);
  return name === undefined ? null : `${name} ${index} of ${total}`;
}

/** What the decision asks, in player words, for the band's left context. */
export function decisionQuestion(
  view: GameState,
  defs: CardDefinitionMap,
  decision: PendingDecision,
  seat: Seat,
  opponentName: string,
): string {
  switch (decision.kind) {
    case "yesNo": {
      const source = typeof decision.params.source === "string" ? decision.params.source : null;
      const sourceId = source ?? null;
      const card = sourceId === null ? undefined : view.cards[sourceId as keyof typeof view.cards];
      const def = card === undefined ? undefined : defs[card.defId];
      const sourceInfo =
        def === undefined
          ? undefined
          : {
              name: def.name,
              rulesText: findCatalogCard(def.name)?.rulesText ?? [],
            };
      return yesNoQuestion(decision, sourceInfo);
    }
    case "chooseOption":
      return chooseOptionQuestion(decision);
    case "chooseName":
      return chooseNameQuestion(decision);
    case "chooseNumber": {
      const bounds = numberBounds(decision);
      return `Choose a number from ${bounds.min} to ${bounds.max}.`;
    }
    case "chooseMode":
      return modeInstruction(modeBounds(decision), executionLabel(decision));
    case "choosePlayer": {
      const options = decision.options.filter(
        (option): option is string => typeof option === "string",
      );
      if (options.length === 0) return "Choose a player.";
      return `Choose ${options
        .map((option) => playerChoiceLabel(option, seat, opponentName))
        .join(" or ")}.`;
    }
    case "chooseLocation": {
      const destination = destinationPrompt(view, defs, decision);
      const options = decision.options.filter(
        (option): option is string => typeof option === "string",
      );
      if (options.length === 0) return "Choose a location.";
      const battlefields = view.battlefields.map((bf) => ({
        id: bf.card,
        name: defs[view.cards[bf.card]?.defId ?? ""]?.name ?? "Battlefield",
      }));
      const names = options.map((option) => locationLabel(option, battlefields)).join(" or ");
      return destination === null ? `Choose ${names}.` : `${destination}: ${names}.`;
    }
    case "chooseTopOrBottom":
      return topOrBottomQuestion;
    case "chooseCostComponent":
      return "Choose which cost is reduced.";
    case "orderItems":
      return "Put the items in order.";
    case "distribute":
      return "Split the damage among the targets.";
    case "assignCombatDamage":
      return "Assign combat damage";
    default: {
      if (decision.kind === "chooseObjects") {
        const bounds = objectBounds(decision);
        const options = decision.options.filter(
          (option): option is string => typeof option === "string",
        );
        return objectsPrompt(
          decision,
          bounds,
          objectsSource(view, defs, decision),
          objectNoun(view, defs, options),
          { view },
        );
      }
      return "Decision";
    }
  }
}

function CardArt({
  name,
  sizes,
  className,
  chainSource,
}: {
  readonly name: string;
  readonly sizes: string;
  readonly className: string;
  readonly chainSource?: string;
}) {
  const art = findCatalogCard(name)?.imageUrl ?? null;
  return (
    <span className={className} data-chain-source={chainSource} aria-hidden="true">
      <CardImage
        src={art}
        sizes={sizes}
        fallback={<span className={styles.artFallback}>{name}</span>}
      />
    </span>
  );
}

function bandState(input: {
  readonly chain: number;
  readonly showdown: boolean;
  readonly over: boolean;
  readonly waiting: boolean;
  readonly decisionMine: boolean;
}): "over" | "decision" | "waiting" | "chain" | "showdown" | "turn" {
  if (input.over) return "over";
  if (input.decisionMine) return "decision";
  if (input.waiting) return "waiting";
  if (input.chain > 0) return "chain";
  if (input.showdown) return "showdown";
  return "turn";
}

export function MainActionBand({ seat, defs, table }: MainActionBandProps) {
  const view = useView(seat);
  const intents = useLegalIntents(seat);
  const decision = usePendingDecision(seat);
  const opponentName = useOpponentName();
  const opponentSeat: Seat = seat === "p1" ? "p2" : "p1";
  const opponentPlate = useSeatPlate(opponentSeat);
  const action = useMainAction(seat);
  const items = view.chain.items;
  const newestFirst = useMemo(() => [...items].reverse(), [items]);
  const top = newestFirst[0];
  const count = items.length;
  const over = view.status.kind === "finished";
  const decisionMine = decision !== null && decision.seat === seat;
  const decisionOther = decision !== null && decision.seat !== seat;
  const waiting =
    !over &&
    action.intent === undefined &&
    decision === null &&
    view.chain.priority !== seat &&
    view.showdown?.focus !== seat &&
    view.turn.turnPlayer !== seat;
  const state = bandState({
    chain: count,
    showdown: view.showdown !== null,
    over,
    waiting: waiting || decisionOther,
    decisionMine,
  });

  const nameOf = (id: string | undefined | null): string => {
    const card = id ? view.cards[id as keyof typeof view.cards] : undefined;
    return card ? (defs[card.defId]?.name ?? "Unknown card") : "Unknown card";
  };
  const sourceName = (item: (typeof newestFirst)[number]) =>
    item.sourceId ? nameOf(item.sourceId) : "Game";
  const topName =
    top === undefined ? null : top.kind === "card" ? nameOf(top.sourceId) : sourceName(top);
  const topPreview = topName === null ? null : catalogPreview(topName);
  const ruleText = topPreview === null ? "" : rulesTextToPlain(topPreview.rulesText);
  const who = (player: Seat) => (player === seat ? "You" : opponentName);
  const moves = top === undefined ? null : moveSummary(view, defs, top);

  const readyRunes = table.you.runes.filter((rune) => !rune.exhausted).length;
  const playableIds = new Set(
    intents.flatMap((intent) =>
      intent.type === "playCard" || intent.type === "hide" ? [intent.cardId as string] : [],
    ),
  );
  const playableCount = playableIds.size;
  const movableCount = new Set(
    intents.flatMap((intent) => (intent.type === "standardMove" ? intent.unitIds : [])),
  ).size;
  const hasPlayOrMove = playableCount > 0 || movableCount > 0;

  const showdown = view.showdown;
  const showdownBf =
    showdown === null
      ? undefined
      : view.battlefields.find((bf) => bf.card === showdown.battlefield);
  const showdownTable =
    showdown === null ? undefined : table.battlefields.find((bf) => bf.id === showdown.battlefield);
  const showdownPlace = showdownBf === undefined ? "Battlefield" : nameOf(showdownBf.card);

  const owner = top === undefined ? null : who(top.controller);
  const ownerClass = top?.controller === seat ? styles.you : styles.opponent;
  const question =
    decisionMine && decision !== null
      ? decisionQuestion(view, defs, decision, seat, opponentName)
      : null;

  const left = (() => {
    if (state === "chain" && top !== undefined) {
      return (
        <div className={styles.contextText}>
          <p className={styles.title}>
            <strong title={topName ?? undefined}>{topName}</strong>{" "}
            <span className={ownerClass}>{owner}</span>
          </p>{" "}
          {/* #1418: where the top item moves what it chose, ahead of its rules text. */}
          <p className={styles.detail} title={moves ?? ruleText}>
            {moves ?? <RulesInline lines={topPreview?.rulesText ?? []} />}
          </p>
        </div>
      );
    }
    if (state === "showdown") {
      return (
        <div className={styles.contextText}>
          <p className={styles.title}>
            <strong>Showdown</strong>
          </p>{" "}
          <p className={styles.detail} title={showdownPlace}>
            {showdownPlace}
          </p>
        </div>
      );
    }
    if (state === "decision") {
      const source =
        typeof decision?.params.source === "string"
          ? nameOf(decision.params.source)
          : decisionMine && decision !== null
            ? objectsSource(view, defs, decision)
            : null;
      return (
        <div className={styles.contextText}>
          <p className={styles.title}>
            <strong title={source ?? question ?? undefined}>{source ?? question}</strong>
          </p>{" "}
          <p className={styles.detail} title={question ?? undefined}>
            {source !== null ? question : "Your choice"}
          </p>
        </div>
      );
    }
    if (state === "waiting" || state === "over") {
      return (
        <div className={styles.contextText}>
          <p className={styles.title}>
            <strong title={opponentName}>{opponentName}</strong>
          </p>{" "}
          <p className={styles.detail}>has Priority</p>
        </div>
      );
    }
    return (
      <div className={styles.contextText}>
        <p className={styles.title}>
          <strong>Your turn</strong>
        </p>{" "}
        <p className={styles.detail}>
          {readyRunes} {readyRunes === 1 ? "rune" : "runes"} ready
        </p>
      </div>
    );
  })();

  const right = (() => {
    if (state === "chain" && top !== undefined) {
      if (newestFirst.length <= 1) {
        return (
          <div className={styles.rightStack}>
            <p className={styles.title}>
              <strong>Last</strong> <span className={styles.soft}>on the Chain</span>
            </p>
          </div>
        );
      }
      const rest = newestFirst.slice(1);
      const shown = rest.slice(0, 4);
      const more = rest.length - shown.length;
      return (
        <div className={styles.thenRow}>
          <span className={styles.thenLabel}>Then</span>{" "}
          <span className={styles.miniList}>
            {shown.map((item) => (
              <CardArt
                key={item.id}
                name={sourceName(item)}
                sizes="30px"
                className={styles.mini!}
              />
            ))}
          </span>{" "}
          {more > 0 ? <span className={styles.more}>+{more} more</span> : null}
        </div>
      );
    }
    if (state === "showdown" && showdown !== null) {
      const yourMight = showdownTable?.yourMight ?? 0;
      const opponentMight = showdownTable?.opponentMight ?? 0;
      return (
        <div className={styles.rightStack}>
          <p className={styles.title}>
            <strong>Might</strong>
          </p>{" "}
          <p className={styles.detail}>
            <span className={`${styles.num} ${styles.you}`}>{yourMight}</span> you{" "}
            <span className={styles.vs}>vs</span>{" "}
            <span className={`${styles.num} ${styles.opponent}`}>{opponentMight}</span>{" "}
            {opponentName}
          </p>
        </div>
      );
    }
    if (state === "decision") {
      return (
        <div className={styles.rightStack}>
          <p className={styles.title}>
            <strong>Your choice</strong>
          </p>{" "}
          <p className={styles.detail}>finish it to go on</p>
        </div>
      );
    }
    if (state === "waiting" || state === "over") {
      const clock = opponentPlate?.clock;
      return clock === undefined ? null : (
        <div className={styles.rightStack}>
          <p className={`${styles.title} ${styles.clock}`} data-testid="band-clock">
            {clock}
          </p>
        </div>
      );
    }
    if (playableCount > 0) {
      return (
        <div className={styles.rightStack}>
          <p className={styles.title}>
            <strong>
              {playableCount} {playableCount === 1 ? "card" : "cards"}
            </strong>
          </p>{" "}
          <p className={styles.detail}>you can still play</p>
        </div>
      );
    }
    if (movableCount > 0) {
      return (
        <div className={styles.rightStack}>
          <p className={styles.title}>
            <strong>
              {movableCount} {movableCount === 1 ? "unit" : "units"}
            </strong>
          </p>{" "}
          <p className={styles.detail}>you can still move</p>
        </div>
      );
    }
    return (
      <div className={styles.rightStack}>
        <p className={styles.title}>
          <strong>Nothing left</strong>
        </p>{" "}
        <p className={styles.detail}>to play or move</p>
      </div>
    );
  })();

  const thumb =
    top !== undefined ? (
      <span className={styles.thumbWrap} data-testid="band-chain-thumb">
        <ViewCardButton card={topPreview} className={styles.thumbButton}>
          <span
            className={`${styles.thumb} ${top.controller === seat ? styles.mine : styles.theirs}`}
          >
            <CardArt
              name={sourceName(top)}
              sizes="36px"
              className={styles.thumbArt!}
              chainSource={top.kind === "card" ? top.id : undefined}
            />
          </span>
        </ViewCardButton>
      </span>
    ) : null;

  return (
    <section
      className={styles.band}
      aria-label="Main action"
      data-testid="main-action-band"
      data-state={state}
      data-gold={state === "turn" && !hasPlayOrMove ? "true" : undefined}
    >
      <div className={styles.left} data-testid="band-context-left">
        {left}
        {thumb}
      </div>
      <div className={styles.center}>
        <ChainAction seat={seat} place="band" />
      </div>
      <div className={styles.right} data-testid="band-context-right">
        {right}
      </div>
    </section>
  );
}
