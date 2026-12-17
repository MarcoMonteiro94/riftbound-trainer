import { describe, expect, it } from "vitest";
import { getCardCatalog } from "@/lib/sim/cards/catalog";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { legalIntents } from "@/lib/sim/engine";
import { defsOf, def, makeGame, namedIn } from "../lot-387/helpers";

/**
 * #617: levantamento de TODAS as Lendas do catálogo com habilidade ativada. Cada uma é montada
 * em Main Phase, com Lenda pronta, pool cheio e um unit amigo + um inimigo na base. A habilidade
 * tem que aparecer em `legalIntents`, exceto as que dependem de um estado que o cenário não
 * monta; estas ficam listadas com o motivo (condição da própria carta, não falha do engine).
 */
const CONDITIONAL: Readonly<Record<string, string>> = {
  // condição de uso da própria carta
  addEnergy: "Darius: precisa de outra carta jogada neste turno (Legion)",
  returnTeemo: "Teemo: precisa de um Teemo em campo ou na Champion Zone",
  moveFromShowdown: "Akali: só durante um showdown",
  moveToOrFromBase: "Yasuo: precisa de um unit amigo na base ou em um campo de batalha",
  playSandSoldierAfterEquipment: "Azir: só depois de jogar um Equipment",
  attachDetachedEquipment: "Jax: precisa de um Equipment solto",
  attachAttachedEquipment: "Jax: precisa de um Equipment preso",
  readyGear: "Jayce: precisa de um Gear em campo",
  spendXpBuffUnit: "Kha'Zix/Poppy: precisa de XP",
  spendXpMoveExhaustedToBase: "Kha'Zix: precisa de XP e de unit exausto",
  spendXpDraw: "Poppy: precisa de XP",
  banishFromTrashAddPower: "Mordekaiser: precisa de carta na Trash",
  returnUnitPlayGold: "Pyke: precisa de unit para devolver",
  drawIfChosenTwice: "Ezreal: precisa de alvos escolhidos duas vezes",
  disempowerExhaustReadyUnit: "Ambessa: precisa da Lenda empoderada",
  disempowerNextUnit: "Ekko: precisa da Lenda empoderada",
  disempowerExhaustGiveAssault: "Kennen: precisa da Lenda empoderada",
  disempowerGiveMinusTwo: "Mel: precisa da Lenda empoderada",
  disempowerDiscardDraw: "Zed: precisa da Lenda empoderada",
  giveAssaultEqualToShield: "K'Sante: precisa de unit com Shield",
  giveGanking: "Miss Fortune: precisa de unit pronto em campo de batalha",
};

const legends = getCardCatalog()
  .filter((card) => card.type === "legend")
  .map((card) => ({ card, script: CARD_SCRIPTS[card.name] }))
  .filter(({ script }) => script?.abilities.some((ability) => ability.kind === "activated"));

describe("#617 survey: Legends with an activated ability", () => {
  it("finds the Legends", () => {
    expect(legends.length).toBeGreaterThanOrEqual(25);
  });

  it("offers every unconditional activated ability of every Legend in Main Phase", () => {
    const missing: string[] = [];
    for (const { card, script } of legends) {
      const legend = def(card.name);
      const unit = def("Adaptatron");
      const game = makeGame(
        { p1: { legend: legend.id, mainDeck: [], base: [unit.id] }, p2: { base: [unit.id] } },
        defsOf(legend, unit),
      );
      const [id] = namedIn(game, "p1", "legendZone", legend.id);
      game.edit((draft) => {
        draft.runePools.p1.energy = 20;
        draft.runePools.p1.universal = 20;
      });
      const offered = legalIntents(game.state, "p1", game.defs).flatMap((i) =>
        i.type === "activateAbility" && i.sourceId === id ? [i.abilityId] : [],
      );
      for (const ability of script!.abilities) {
        if (ability.kind !== "activated" || offered.includes(ability.id)) continue;
        if (!(ability.id in CONDITIONAL)) missing.push(`${card.name}: ${ability.id}`);
      }
    }
    expect(missing).toEqual([]);
  }, 60_000);
});
