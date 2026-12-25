/**
 * Procura seeds para os specs de real play que dependem das jogadas do bot, sem navegador.
 *
 *   pnpm exec tsx scripts/play/seed-search.ts <cenário...> [--from 1] [--to 3000] [--count 3]
 *
 * Monta a partida como o `/practice` monta (mesma query, mesmo controller, mesmo bot e Auto
 * resolve), joga as ações do spec e confere o que o spec prova. Quando o bot muda, rode de
 * novo e troque a seed do spec; a seed só vale depois que o spec passar no navegador.
 */

import {
  createPracticeController,
  parsePracticeParams,
} from "../../src/app/practice/practice-params";
import { type BotLevel } from "../../src/lib/sim/ai";
import { deckListToConfig, getCardCatalog } from "../../src/lib/sim/cards";
import {
  autoPay,
  createBotRunner,
  playIntentFor,
  type MatchController,
  type SavedPracticeDeck,
} from "../../src/lib/sim/client";
import {
  cardInstanceId,
  prospectiveCost,
  spendContext,
  type IntentInput,
} from "../../src/lib/sim/engine";
import {
  COMBAT_SPELL_BOT_DECK,
  COMBAT_SPELL_DECK,
  FALLEN_FELINE_BOT_DECK,
  NO_SPELL_DECK,
  PIERCING_BOT_DECK,
  PIERCING_LIGHT_DECK,
  PUNCH_COMBAT_DECK,
  RECALL_ATTACHMENT_DECK,
  RECALL_BOT_DECK,
} from "../../tests/e2e/real-play/decks";
import { loadDeck, type DeckFile } from "./driver";

const ME = "p1";
const BOT = "p2";

/** O spec não vale nesta seed: o motivo ajuda a ajustar a busca. */
class Miss extends Error {}

function need(condition: unknown, why: string): asserts condition {
  if (!condition) throw new Miss(why);
}

interface Options {
  readonly deck: string | DeckFile;
  readonly opponent?: string | DeckFile;
  readonly seed: number;
  readonly level?: BotLevel;
  readonly autoResolve?: "on" | "off";
}

const savedDecks = new Map<string, SavedPracticeDeck>();

function savedDeck(id: string, deck: string | DeckFile): SavedPracticeDeck {
  const key = `${id}:${typeof deck === "string" ? deck : JSON.stringify(deck)}`;
  const known = savedDecks.get(key);
  if (known) return known;
  const list = typeof deck === "string" ? loadDeck(deck) : deck;
  const { config, defs, unscriptedCount } = deckListToConfig(list, getCardCatalog());
  const saved = { id, name: id, list: config, defs, unscriptedCount };
  savedDecks.set(key, saved);
  return saved;
}

/** A partida vista pelo jogador da tela. */
class Table {
  private constructor(readonly controller: MatchController) {}

  static async start(options: Options): Promise<Table> {
    const saved = [savedDeck("local-verify", options.deck)];
    const query = new URLSearchParams({
      seed: String(options.seed),
      vs: "bot",
      first: ME,
      setup: "auto",
      level: options.level ?? "facil",
      p1: "local-verify",
    });
    if (options.opponent !== undefined) {
      saved.push(savedDeck("local-verify-bot", options.opponent));
      query.set("p2", "local-verify-bot");
    }
    const setup = parsePracticeParams(query, saved);
    if (setup.kind !== "seed") throw new Error(`bad setup: ${JSON.stringify(setup)}`);
    const controller = createPracticeController(setup, saved);
    controller.setAutoResolveMode(options.autoResolve ?? "on");
    controller.attachBot(
      BOT,
      createBotRunner(options.level ?? "facil", {
        defs: controller.defs,
        pool: controller.pool,
      }),
      { botSeed: options.seed },
    );
    const table = new Table(controller);
    await table.settle();
    await table.send("mulligan", (intent) => intent.type === "mulligan" && !intent.cardIds.length);
    if (table.legal().some((intent) => intent.type === "startGame")) {
      await table.send("start", (intent) => intent.type === "startGame");
    }
    need(table.myMain(), "the game did not open on my turn");
    return table;
  }

  async settle(): Promise<void> {
    for (let i = 0; i < 100_000; i++) {
      await new Promise((resolve) => setImmediate(resolve));
      const error = this.controller.getBotError();
      if (error) throw error;
      if (!this.controller.isBotThinking()) return;
    }
    throw new Error("the bot never answered");
  }

  get state() {
    return this.controller.getState();
  }

  legal(): IntentInput[] {
    return this.controller.legalIntents(ME);
  }

  dispatch(intent: IntentInput): void {
    const result = this.controller.dispatch(intent);
    need(result.ok, `illegal ${intent.type}: ${result.ok ? "" : result.error.message}`);
  }

  async send(what: string, match: (intent: IntentInput) => boolean): Promise<void> {
    const intent = this.legal().find(match);
    need(intent, `no legal ${what}`);
    this.dispatch(intent);
    await this.settle();
  }

  name(id: string): string {
    const card = this.state.cards[cardInstanceId(id)];
    return card ? (this.controller.defs[card.defId]?.name ?? "") : "";
  }

  myMain(): boolean {
    const { turn, status, chain, showdown, pendingDecision } = this.state;
    return (
      status.kind === "playing" &&
      turn.turnPlayer === ME &&
      turn.phase === "main" &&
      chain.items.length === 0 &&
      showdown === null &&
      pendingDecision === null
    );
  }

  inHand(name: string): string | undefined {
    return this.state.players[ME].hand.find((id) => this.name(id) === name);
  }

  /** As units/gear de um dono na Base. */
  base(seat: "p1" | "p2", name?: string): string[] {
    return this.state.players[seat].base.filter((id) => !name || this.name(id) === name);
  }

  battlefield(name: string) {
    const found = this.state.battlefields.find((bf) => this.name(bf.card) === name);
    need(found, `no battlefield ${name}`);
    return found;
  }

  /** O payWith que a UI monta (auto-pay sobre a visão do jogador). */
  private payment(cardId: string) {
    const view = this.controller.getView(ME);
    const id = cardInstanceId(cardId);
    const card = view.cards[id]!;
    const def = this.controller.defs[card.defId]!;
    const { defs, rules } = this.controller;
    const cost = prospectiveCost(view, ME, id, def, defs, rules);
    return (
      cost &&
      autoPay(view, ME, cost, defs, {
        cardDomains: def.domains,
        keepFor: view.players[ME].hand.filter((other) => other !== cardId),
        context: spendContext(view, { kind: "playCard", cardType: def.type }),
      })
    );
  }

  /** Joga uma carta da mão com auto-pay; `at` é o nome do battlefield, sem ele é a Base. */
  async play(name: string, at?: string): Promise<void> {
    const cardId = this.inHand(name);
    need(cardId, `${name} not in hand`);
    const id = cardInstanceId(cardId);
    const intents = this.legal();
    const location = at
      ? { kind: "battlefield" as const, id: this.battlefield(at).card }
      : undefined;
    const intent =
      playIntentFor(intents, id, location as never) ??
      (at ? undefined : playIntentFor(intents, id, { kind: "base", seat: ME } as never));
    need(intent, `${name} is not playable`);
    this.dispatch({ ...intent, payWith: this.payment(cardId) ?? intent.payWith ?? [] });
    await this.settle();
  }

  async answer(value: boolean): Promise<void> {
    await this.send(`answer ${value}`, (i) => i.type === "decide" && i.answer === value);
  }

  /** Escolhe exatamente estas cartas na decisão aberta. */
  async choose(...names: string[]): Promise<void> {
    await this.send(`choose ${names.join(", ")}`, (i) => {
      if (i.type !== "decide") return false;
      const answer = Array.isArray(i.answer) ? i.answer : [i.answer];
      const chosen = answer.map((id) => (typeof id === "string" ? this.name(id) : ""));
      return chosen.length === names.length && names.every((n, k) => chosen[k] === n);
    });
  }

  async move(unitId: string, to: string): Promise<void> {
    const battlefield = this.battlefield(to).card;
    await this.send(
      `move to ${to}`,
      (i) =>
        i.type === "standardMove" &&
        i.unitIds.length === 1 &&
        i.unitIds[0] === unitId &&
        i.destination.kind === "battlefield" &&
        i.destination.id === battlefield,
    );
  }

  /** `passChain` do driver: passa enquanto houver chain ou showdown e nenhuma decisão minha. */
  async passChain(): Promise<void> {
    for (let i = 0; i < 12; i++) {
      if (this.state.pendingDecision?.seat === ME) return;
      const pass = this.legal().find((x) => x.type === "passPriority" || x.type === "passFocus");
      if (!pass) return;
      this.dispatch(pass);
      await this.settle();
    }
  }

  /** `endTurn` do driver: encerra e passa até a vez voltar. */
  async endTurn(onDecision?: () => Promise<void>): Promise<void> {
    const before = this.state.turn.number;
    await this.send("end turn", (i) => i.type === "endTurn");
    for (let i = 0; i < 60; i++) {
      if (this.myMain() && this.state.turn.number > before) return;
      need(this.state.status.kind === "playing", "the match ended");
      if (this.state.pendingDecision?.seat === ME) {
        need(onDecision, `decision during the turn change (${this.state.pendingDecision.kind})`);
        await onDecision();
        continue;
      }
      const pass = this.legal().find((x) => x.type === "passPriority" || x.type === "passFocus");
      need(pass, "stuck during the turn change");
      this.dispatch(pass);
      await this.settle();
    }
    throw new Miss("the bot never handed the turn back");
  }

  /** Quem jogou a carta `name`, em ordem. */
  playedBy(name: string): string[] {
    return this.controller
      .getEvents()
      .flatMap((event) =>
        event.kind === "cardPlayed" && this.controller.defs[event.defId]?.name === name
          ? [event.seat]
          : [],
      );
  }
}

type Scenario = (seed: number) => Promise<string>;

/** bot-combat-spell-1474 */
const combatSpell: Scenario = async (seed) => {
  const t = await Table.start({
    deck: COMBAT_SPELL_DECK,
    opponent: COMBAT_SPELL_BOT_DECK,
    seed,
    level: "normal",
  });
  for (let turn = 0; turn < 2; turn++) {
    await t.play("Clockwork Keeper");
    await t.answer(false);
    await t.endTurn();
  }
  const keepers = t.state.battlefields.flatMap((bf) =>
    bf.units.filter((id) => t.name(id) === "Clockwork Keeper"),
  );
  need(keepers.length === 1, "no single bot Keeper on a battlefield");
  const botKeeper = keepers[0]!;
  need(t.state.cards[botKeeper]!.controller === BOT, "the Keeper there is mine");
  const field = t.state.battlefields.find((bf) => bf.units.includes(botKeeper))!;
  const fieldName = t.name(field.card);
  need(t.playedBy("En Garde").length === 0, "En Garde already played");
  const mine = t.base(ME, "Clockwork Keeper")[0];
  need(mine, "no Keeper of mine to move");
  await t.move(mine, fieldName);
  await t.send("pass Focus", (i) => i.type === "passFocus");
  need(t.playedBy("En Garde").includes(BOT), "the bot did not play En Garde");
  await t.passChain();
  if (t.legal().some((i) => i.type === "passFocus")) {
    await t.send("pass Focus", (i) => i.type === "passFocus");
    await t.passChain();
  }
  need(t.myMain(), "not back to my Main");
  need(t.battlefield(fieldName).units.includes(botKeeper), "the bot Keeper left the field");
  return `battlefield ${fieldName}`;
};

/** fallen-feline-1372 */
const feline: Scenario = async (seed) => {
  const t = await Table.start({
    deck: NO_SPELL_DECK,
    opponent: FALLEN_FELINE_BOT_DECK,
    seed,
    level: "normal",
  });
  await t.endTurn();
  need(t.playedBy("Fallen Feline").includes(BOT), "no Fallen Feline on the bot's first turn");
  need(t.base(BOT, "Fallen Feline").length > 0, "Feline is not in the bot's Base");
  return "";
};

/** recall-attachments-1137 */
const recall: Scenario = async (seed) => {
  const camp = "Trifarian War Camp";
  const t = await Table.start({ deck: RECALL_ATTACHMENT_DECK, opponent: RECALL_BOT_DECK, seed });
  await t.play("Scuttle Crab");
  for (let turn = 0; turn < 4; turn++) await t.endTurn();
  need(t.inHand("Cull") && t.inHand("Back Off"), "no Cull + Back Off on turn 5");
  const manufactor = t.battlefield(camp).units.find((id) => t.name(id) === "Faithful Manufactor");
  need(manufactor, "no Faithful Manufactor at the camp");
  const crab = t.base(ME, "Scuttle Crab")[0];
  need(crab, "my Scuttle Crab is gone");
  await t.play("Cull");
  const cull = t.base(ME, "Cull")[0];
  need(cull, "Cull did not reach the Base");
  await t.send(
    "equip",
    (i) => i.type === "activateAbility" && i.sourceId === cull && i.abilityId.includes("equip"),
  );
  for (
    let step = 0;
    step < 10 && !t.state.cards[cardInstanceId(crab)]!.attachments?.length;
    step++
  ) {
    const pending = t.state.pendingDecision;
    if (pending?.seat === ME) {
      const no = t.legal().find((i) => i.type === "decide" && i.answer === false);
      t.dispatch(no ?? t.legal().find((i) => i.type === "decide")!);
      await t.settle();
    } else await t.passChain();
  }
  await t.play("Back Off");
  if (t.state.pendingDecision?.seat === ME) await t.choose("Faithful Manufactor");
  await t.passChain();
  await t.move(crab, camp);
  for (let step = 0; step < 30 && !t.myMain(); step++) {
    const legal = t.legal();
    const next =
      legal.find((i) => i.type === "decide" && i.answer === false) ??
      legal.find((i) => i.type === "decide") ??
      legal.find((i) => i.type === "passFocus" || i.type === "passPriority");
    need(next, "stuck in the Combat");
    t.dispatch(next);
    await t.settle();
  }
  need(t.myMain(), "the Combat did not end on my Main");
  need(t.base(ME, "Scuttle Crab").includes(crab), "the Crab was not recalled");
  need(t.battlefield(camp).units.includes(manufactor), "the Manufactor did not survive the Combat");
  return "";
};

/** repeat-piercing-1407: hot-seat, o spec joga os dois assentos; a seed só precisa dar as cartas. */
const piercing: Scenario = async (seed) => {
  const saved = [
    savedDeck("local-verify", PIERCING_LIGHT_DECK),
    savedDeck("local-verify-bot", PIERCING_BOT_DECK),
  ];
  const query = new URLSearchParams({
    seed: String(seed),
    vs: "hotseat",
    first: ME,
    setup: "auto",
    p1: "local-verify",
    p2: "local-verify-bot",
  });
  const setup = parsePracticeParams(query, saved);
  if (setup.kind !== "seed") throw new Error(`bad setup: ${JSON.stringify(setup)}`);
  const c = createPracticeController(setup, saved);
  const named = (id: string) => c.defs[c.getState().cards[cardInstanceId(id)]!.defId]!.name;
  const send = (seat: "p1" | "p2", what: string, match: (i: IntentInput) => boolean) => {
    const intent = c.legalIntents(seat).find(match);
    need(intent, `no legal ${what}`);
    const result = c.dispatch(intent);
    need(result.ok, `illegal ${what}`);
  };
  const handHas = (seat: "p1" | "p2", name: string) =>
    c.getState().players[seat].hand.some((id) => named(id) === name);
  for (const seat of [ME, BOT] as const) {
    send(seat, "keep", (i) => i.type === "mulligan" && !i.cardIds.length);
  }
  if (c.legalIntents(ME).some((i) => i.type === "startGame")) {
    send(ME, "start", (i) => i.type === "startGame");
  }
  const fields = c.getState().battlefields.map((bf) => named(bf.card));
  // Os dois sem efeito que mude o dano: o Void Gate somaria 1 e o Corsair morreria com um só.
  need(
    fields.includes("Windswept Hillock") && fields.includes("Trifarian War Camp"),
    "not the Hillock and the War Camp",
  );
  send(ME, "end turn", (i) => i.type === "endTurn");
  need(handHas(BOT, "Crackshot Corsair"), "p2 has no Crackshot Corsair on its first turn");
  need(handHas(BOT, "Petty Officer"), "p2 has no Petty Officer");
  need(handHas(ME, "Piercing Light"), "p1 has no Piercing Light");
  return "";
};

/** token-banish-829 (Temporal Breach) */
const tokenBanish: Scenario = async (seed) => {
  const t = await Table.start({ deck: "ekko-breach", seed });
  await t.endTurn();
  await t.play("Iterative Design");
  await t.passChain();
  await t.endTurn();
  const mech = t.base(ME).find((id) => t.name(id) === "Mech");
  need(mech, "no Mech token");
  const to = t.controller
    .legalIntents(ME)
    .find((i) => i.type === "standardMove" && i.unitIds.length === 1 && i.unitIds[0] === mech);
  need(to && to.type === "standardMove" && to.destination.kind === "battlefield", "Mech stuck");
  t.dispatch(to);
  await t.settle();
  if (t.legal().some((i) => i.type === "passFocus")) {
    await t.send("pass Focus", (i) => i.type === "passFocus");
  }
  await t.passChain();
  need(t.myMain(), "not my Main after the move");
  await t.play("Temporal Breach");
  await t.choose("Mech");
  await t.passChain();
  need(t.myMain() && !t.base(ME).includes(mech), "the Mech was not banished");
  return "";
};

/** tryndamere-ganking */
const tryndamere: Scenario = async (seed) => {
  const t = await Table.start({ deck: "tryndamere", seed });
  for (let turn = 0; turn < 3; turn++) await t.endTurn();
  await t.play("Tryndamere - Wrathful");
  await t.endTurn();
  const unit = t.base(ME, "Tryndamere - Wrathful")[0];
  need(unit, "Tryndamere is not in my Base");
  await t.move(unit, "Altar to Unity");
  await t.passChain();
  await t.endTurn();
  const altar = t.battlefield("Altar to Unity");
  need(altar.units.includes(cardInstanceId(unit)), "Tryndamere left the Altar");
  await t.move(unit, "Trifarian War Camp");
  return "";
};

/** bot-toast-1343 */
const toast: Scenario = async (seed) => {
  const t = await Table.start({ deck: "annie", seed });
  for (let turn = 0; turn < 3; turn++) await t.endTurn();
  need(t.playedBy("Garen - Commander").includes(BOT), "the bot did not play Garen - Commander");
  need(
    t
      .base(BOT)
      .some((id) => t.controller.defs[t.state.cards[cardInstanceId(id)]!.defId]?.type !== "rune"),
    "no card on the bot's Base",
  );
  await t.play("Disintegrate");
  need(t.state.pendingDecision?.seat === ME, "Disintegrate asked for no target");
  return "";
};

/** decision-sheet-1050 (dano 12) e os dois overlay-matrix de Punch First */
const punch: Scenario = async (seed) => {
  const academy = "Bandle Scouts' Academy";
  const t = await Table.start({ deck: PUNCH_COMBAT_DECK, seed });
  let played = false;
  for (let step = 0; step < 6 && !played; step++) {
    const card = t.inHand("Garen - Rugged");
    if (card && t.legal().some((i) => i.type === "playCard" && i.cardId === card)) {
      await t.play("Garen - Rugged");
      await t.passChain();
      played = t.base(ME, "Garen - Rugged").length > 0;
    }
    if (!played) await t.endTurn();
  }
  need(played, "Garen never reached the Base");
  let garen: string | undefined;
  for (let step = 0; step < 8 && !garen; step++) {
    const defenders = t
      .battlefield(academy)
      .units.filter((id) => /^(Vanguard Attendant|Petty Officer)/.test(t.name(id)));
    const unit = t.base(ME, "Garen - Rugged")[0];
    const canMove = t
      .legal()
      .some((i) => i.type === "standardMove" && i.unitIds.includes(unit as never));
    if (defenders.length >= 2 && unit && canMove) garen = unit;
    else await t.endTurn();
  }
  need(garen, "no Attendant + Officer at the Academy with Garen ready");
  const defenders = t
    .battlefield(academy)
    .units.map((id) => t.name(id))
    .sort();
  need(
    defenders.join() === "Petty Officer,Vanguard Attendant",
    `defenders are ${defenders.join(", ")}`,
  );
  await t.move(garen, academy);
  // Pilha grande num battlefield sobrepõe os alvos no celular em pé (390x844).
  const crowd = Math.max(
    ...t.state.battlefields.flatMap((bf) =>
      (["p1", "p2"] as const).map(
        (seat) => bf.units.filter((id) => t.state.cards[id]!.controller === seat).length,
      ),
    ),
  );
  need(crowd <= 3, "a battlefield is too crowded to hit every target");
  need(t.inHand("Punch First"), "no Punch First");
  await t.play("Punch First");
  need(t.state.pendingDecision?.seat === ME, "Punch First asked for no target");
  await t.choose("Garen - Rugged");
  await t.passChain();
  for (let step = 0; step < 30; step++) {
    if (t.state.pendingDecision?.seat === ME && /damage/i.test(t.state.pendingDecision.kind)) {
      return `units per side: ${crowd}`;
    }
    const legal = t.legal();
    const next =
      legal.find((i) => i.type === "passFocus") ??
      legal.find((i) => i.type === "decide" && i.answer === false) ??
      legal.find((i) => i.type === "decide") ??
      legal.find((i) => i.type === "passPriority");
    need(next, "stuck before the damage assignment");
    t.dispatch(next);
    await t.settle();
  }
  throw new Miss("no damage assignment");
};

export const SCENARIOS: Record<string, Scenario> = {
  "bot-combat-spell-1474": combatSpell,
  "fallen-feline-1372": feline,
  "recall-attachments-1137": recall,
  "repeat-piercing-1407": piercing,
  "token-banish-829": tokenBanish,
  "tryndamere-ganking": tryndamere,
  "bot-toast-1343": toast,
  "punch-first-1050": punch,
};

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const option = (name: string, fallback: number) => {
    const at = args.indexOf(`--${name}`);
    return at < 0 ? fallback : Number(args.splice(at, 2)[1]);
  };
  const from = option("from", 1);
  const to = option("to", 3000);
  const count = option("count", 3);
  const names = args.length > 0 ? args : Object.keys(SCENARIOS);
  for (const name of names) {
    const scenario = SCENARIOS[name];
    if (!scenario) throw new Error(`unknown scenario "${name}": ${Object.keys(SCENARIOS)}`);
    const found: string[] = [];
    const misses = new Map<string, number>();
    for (let seed = from; seed <= to && found.length < count; seed++) {
      if (seed > from && (seed - from) % 2000 === 0) {
        process.stderr.write(`${name}: ${seed - from} seeds tried\n`);
      }
      try {
        const note = await scenario(seed);
        found.push(`${seed}${note ? ` (${note})` : ""}`);
        process.stdout.write(`${name}: seed ${found.at(-1)}\n`);
      } catch (error) {
        if (!(error instanceof Miss)) throw error;
        misses.set(error.message, (misses.get(error.message) ?? 0) + 1);
      }
    }
    process.stdout.write(`${name}: ${found.join(", ") || "none"}\n`);
    if (found.length === 0 || process.env.SEED_SEARCH_WHY) {
      const top = [...misses].sort((a, b) => b[1] - a[1]).slice(0, 8);
      for (const [why, times] of top) process.stdout.write(`  ${times}× ${why}\n`);
    }
  }
}

void main();
