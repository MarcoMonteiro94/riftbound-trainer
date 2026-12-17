import { describe, expect, it } from "vitest";
import { legalIntents, type CardDefinition } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  becomeField,
  def,
  defsOf,
  dummy,
  free,
  makeGame,
  namedIn,
  placeAt,
  playOut,
} from "../lot-344/helpers";

/** #651: uma habilidade ativada com custo `spendXp` só é oferecida quando o XP cobre o custo. */

const ally = dummy("ally", 3);
const other = dummy("other", 1);
// Heisho torna o custo dependente do alvo: com mais de um alvo, o pagamento só acontece depois da escolha.
const HEISHO = "Heisho, Shell of the World";

const cases = Object.entries(CARD_SCRIPTS).flatMap(([name, script]) =>
  script.abilities.flatMap((ability) =>
    ability.kind === "activated" && (ability.cost.spendXp ?? 0) > 0
      ? [{ name, abilityId: ability.id, xp: ability.cost.spendXp! }]
      : [],
  ),
);

function setup(card: CardDefinition, xp: number) {
  const defs = defsOf(card, ally, other, def(HEISHO));
  const game = makeGame(
    card.type === "legend"
      ? { p1: { legend: card.id, base: [ally.id, other.id] } }
      : { p1: { base: [card.id, ally.id, other.id] } },
    defs,
  );
  const [source] =
    card.type === "legend"
      ? game.state.players.p1.legendZone
      : namedIn(game, "p1", "base", card.id);
  becomeField(game, 1, HEISHO);
  const [unit] = namedIn(game, "p1", "base", ally.id);
  placeAt(game, 0, "p1", [unit!]);
  game.edit((draft) => {
    draft.players.p1.xp = xp;
    draft.cards[unit!]!.exhausted = true;
  });
  return { game, source: source! };
}

const offered = (game: ReturnType<typeof setup>["game"], source: string, abilityId: string) =>
  legalIntents(game.state, "p1", game.defs).some(
    (intent) =>
      intent.type === "activateAbility" &&
      intent.sourceId === source &&
      intent.abilityId === abilityId,
  );

describe("#651: spendXp activated abilities are offered only when payable", () => {
  it("covers the scripts that spend XP", () => {
    expect(cases.length).toBeGreaterThanOrEqual(7);
  });

  describe.each(cases)("$name — $abilityId (spend $xp XP)", ({ name, abilityId, xp }) => {
    const card = free(name);

    it("is not offered with one XP short", () => {
      const { game, source } = setup(card, xp - 1);
      expect(offered(game, source, abilityId)).toBe(false);
    });

    it("is offered with enough XP", () => {
      const { game, source } = setup(card, xp);
      expect(offered(game, source, abilityId)).toBe(true);
    });
  });

  it("Kha'Zix: 0 XP offers neither ability; 1 XP offers only the Buff one and it completes", () => {
    const khazix = free("Kha'Zix - Voidreaver");
    const empty = setup(khazix, 0);
    expect(offered(empty.game, empty.source, "spendXpBuffUnit")).toBe(false);
    expect(offered(empty.game, empty.source, "spendXpMoveExhaustedToBase")).toBe(false);

    const { game, source } = setup(khazix, 1);
    expect(offered(game, source, "spendXpBuffUnit")).toBe(true);
    expect(offered(game, source, "spendXpMoveExhaustedToBase")).toBe(false);
    const unit = game.state.battlefields[0]!.units[0];
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: source,
      abilityId: "spendXpBuffUnit",
    });
    playOut(game, { pick: () => [unit!] });
    expect(game.state.players.p1.xp ?? 0).toBe(0);
    expect(game.state.cards[source]!.exhausted).toBe(true);
  });
});
