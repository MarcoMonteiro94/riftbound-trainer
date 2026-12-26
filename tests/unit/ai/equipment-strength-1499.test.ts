/**
 * A força medida não pode voltar a deixar Equipment pagável na mão (#822): a nota aprendida,
 * sozinha, prefere guardar a carta e as runas. Partida Azir × Azir (bot com a Legend do
 * Ivern) em que o outro assento só passa.
 */
import { describe, expect, it } from "vitest";
import azir from "../../../scripts/play/decks/azir.json";
import { botInput, botRng, createPracticeBot, poolFromConfig } from "@/lib/sim/ai";
import { deckListToConfig, getCardCatalog } from "@/lib/sim/cards";
import {
  applyIntent,
  canonicalPayment,
  createGame,
  DEFAULT_RULES,
  legalIntents,
  SEATS,
  type GameState,
} from "@/lib/sim/engine";

const mine = deckListToConfig(azir, getCardCatalog());
const theirs = deckListToConfig(
  { ...azir, legend: "Ivern - Green Father", champion: "Ivern - Friend to All" },
  getCardCatalog(),
);
const defs = { ...mine.defs, ...theirs.defs };

/** Joga até o bot (p2) encerrar `turns` turnos; o p1 passa em tudo. */
function botTurns(seed: number, turns: number): GameState {
  const config = {
    seed,
    mode: "duel" as const,
    players: { p1: mine.config, p2: theirs.config },
    setup: "auto" as const,
    firstPlayer: "p1" as const,
  };
  const bot = createPracticeBot("mestre", seed, { pool: poolFromConfig(config), defs });
  let state = createGame(config, defs, DEFAULT_RULES);
  let ended = 0;
  for (let step = 0; step < 600 && ended < turns && state.status.kind !== "finished"; step++) {
    const legal = {
      p1: legalIntents(state, "p1", defs),
      p2: legalIntents(state, "p2", defs),
    };
    const seat = SEATS.find((who) => legal[who].some((intent) => intent.type !== "concede"))!;
    const intent =
      seat === "p2"
        ? bot.choose(
            botInput(state, seat, defs, { rng: botRng(seed, seat, state.seq), legal: legal[seat] }),
          )
        : (legal.p1.find((entry) => entry.type === "mulligan" && entry.cardIds.length === 0) ??
            legal.p1.find((entry) => entry.type === "passPriority" || entry.type === "passFocus") ??
            legal.p1.find((entry) => entry.type === "endTurn") ??
            legal.p1.find((entry) => entry.type !== "concede"))!;
    if (seat === "p2" && intent.type === "endTurn") ended += 1;
    state = applyIntent(state, intent, defs, DEFAULT_RULES).state;
  }
  expect(ended).toBe(turns);
  return state;
}

function payableEquipment(state: GameState): string[] {
  return state.players.p2.hand.flatMap((id) => {
    const card = defs[state.cards[id]!.defId]!;
    const equip = card.keywords?.some((keyword) => keyword.id === "equip") === true;
    const cost = { energy: card.energyCost, power: card.powerCost };
    return equip && canonicalPayment(state, "p2", cost, defs, card.domains) !== null
      ? [card.name]
      : [];
  });
}

describe("measured strength and Equipment (#1499, #822)", () => {
  it("does not end a turn holding payable Equipment", () => {
    const state = botTurns(4, 2);
    expect(payableEquipment(state)).toEqual([]);
  }, 120_000);
});
