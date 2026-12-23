/**
 * #1453: os atalhos de CPU não mudam resultado. Em partidas persona x persona
 * de seeds fixas, cada `activateRune` legal é o que um `checkIntent` por runa
 * aceita, e os efeitos lidos de um rascunho são os de calcular do zero.
 * A comparação jogada a jogada com a base é `scripts/bench/persona-equivalence.sh`.
 */
import { current, produce } from "immer";
import { describe, expect, it } from "vitest";
import {
  allEffects,
  checkIntent,
  DEFAULT_RULES,
  SEATS,
  type CardDefinitionMap,
  type GameState,
  type IntentInput,
} from "@/lib/sim/engine";
import { playPersonaMatch } from "../../../scripts/bench/persona-match";

const providers = DEFAULT_RULES.effectProviders;

/** Os `activateRune` aceitos conferindo cada runa sozinha, na ordem de `legalIntents`. */
function runesByCheck(state: GameState, seat: "p1" | "p2", defs: CardDefinitionMap) {
  const accepted: IntentInput[] = [];
  for (const owner of seat === "p1" ? SEATS : [...SEATS].reverse()) {
    for (const runeId of state.players[owner].base) {
      if (defs[state.cards[runeId]!.defId]?.type !== "rune") continue;
      for (const ability of ["exhaust", "recycle"] as const) {
        const intent: IntentInput = { type: "activateRune", seat, runeId, ability };
        if (checkIntent(state, intent, defs).ok) accepted.push(intent);
      }
    }
  }
  return accepted;
}

const byRune = (intent: IntentInput) =>
  intent.type === "activateRune" ? `${intent.runeId}:${intent.ability}` : "";

/** Lê os efeitos de um rascunho escrito duas vezes e compara com o cálculo direto. */
function expectDraftEffects(state: GameState, defs: CardDefinitionMap): void {
  produce(state, (draft) => {
    for (const write of [
      () => {
        draft.seq += 1;
      },
      () => {
        for (const card of Object.values(draft.cards)) card.damage += 1;
      },
      () => {
        for (const battlefield of draft.battlefields) battlefield.units.length = 0;
      },
    ]) {
      write();
      const fresh = allEffects(current(draft) as GameState, defs, providers);
      expect(allEffects(draft as GameState, defs, providers)).toEqual(fresh);
      expect(allEffects(draft as GameState, defs, providers)).toEqual(fresh);
    }
  });
}

describe("#1453 atalhos de CPU", () => {
  it.each([0, 5, 17, 29])(
    "partida %i: runas legais e efeitos de rascunho iguais aos diretos",
    (index) => {
      let states = 0;
      let runes = 0;
      playPersonaMatch(index, {
        onState(session) {
          states += 1;
          if (states % 3 !== 0) return;
          for (const seat of SEATS) {
            const listed = session
              .legalFor(seat)
              .filter((intent) => intent.type === "activateRune");
            const expected = runesByCheck(session.state, seat, session.defs);
            expect(listed.map(byRune).sort()).toEqual(expected.map(byRune).sort());
            runes += listed.length;
          }
          if (states % 15 === 0) expectDraftEffects(session.state, session.defs);
        },
        maxMoves: 120,
      });
      expect(runes).toBeGreaterThan(0);
    },
    60_000,
  );
});
