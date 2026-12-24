/**
 * #1489: o erro da persona é humano, não absurdo. Com o ruído de qualquer habilidade, ela
 * nunca recusa um benefício de graça, nem anula a própria mágica.
 */
import { describe, expect, it } from "vitest";
import { botInput, botRng, createHeuristicBot, type Bot } from "@/lib/sim/ai";
import { DEFAULT_RULES, type CardDefinition, type IntentInput } from "@/lib/sim/engine";
import { createPersonaChooser, PERSONAS } from "@/server/online/personas";
import { defsOf, free, makeGame, namedIn, settle, type Game } from "../scripts/lot-308/helpers";

const SEEDS = 25;

/** As escolhas de todas as personas na posição, em várias seeds. */
function choices(game: Game): IntentInput[] {
  return PERSONAS.flatMap((persona) => {
    const bot: Bot = createPersonaChooser(persona);
    return Array.from({ length: SEEDS }, (_, seed) =>
      bot.choose(
        botInput(game.state, "p1", game.defs, {
          rng: botRng(seed + 1, "p1", game.state.seq),
          rules: DEFAULT_RULES,
        }),
      ),
    );
  });
}

describe("#1489 erro plausível", () => {
  it("never declines the free Equipment of [Weaponmaster]", () => {
    const adept = free("Sentinel Adept");
    const sword = free("Long Sword");
    const defs = defsOf(adept, sword);
    const game = makeGame({ p1: { hand: [adept.id], base: [sword.id] } }, defs);
    const [gear] = namedIn(game, "p1", "base", sword.id);
    game.play(adept.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    for (const intent of choices(game)) {
      expect(intent).toMatchObject({ type: "decide", answer: [gear] });
    }
  });

  it("never counters its own spell", () => {
    const discipline = free("Discipline");
    const defy = free("Defy");
    const unit = free("Pit Rookie");
    const defs = defsOf(discipline, defy, unit);
    const game = makeGame(
      { p1: { hand: [discipline.id, defy.id, defy.id], base: [unit.id] } },
      defs,
    );
    game.play(discipline.id);
    if (game.state.pendingDecision) {
      game.decide([namedIn(game, "p1", "base", unit.id)[0]!]);
    }
    expect(game.state.chain.items).toHaveLength(1);
    const played = choices(game).filter((intent) => intent.type === "playCard");
    expect(played).toHaveLength(0);
  });

  it("does not counter its own spell when only an enemy ability is on top of it", () => {
    const discipline = free("Discipline");
    const defy = free("Defy");
    const unit = free("Pit Rookie");
    const defs = defsOf(discipline, defy, unit);
    const game = makeGame(
      { p1: { hand: [discipline.id, defy.id], base: [unit.id] }, p2: { base: [unit.id] } },
      defs,
    );
    game.play(discipline.id);
    if (game.state.pendingDecision) game.decide([namedIn(game, "p1", "base", unit.id)[0]!]);
    // Uma habilidade do oponente por cima: o Defy só anula mágica, e a única é a própria.
    game.edit((draft) => {
      draft.chain.items.push({
        id: "chx" as never,
        kind: "ability",
        controller: "p2",
        status: "finalized",
        sourceId: draft.players.p2.base[0]!,
        abilityId: "x",
        payload: {} as (typeof draft.chain.items)[number]["payload"],
      });
    });
    const played = choices(game).filter((intent) => intent.type === "playCard");
    expect(played).toHaveLength(0);
  });

  it("does not play Riposte when the only spell to counter is its own", () => {
    const discipline = free("Discipline");
    const riposte = free("Riposte");
    const unit = free("Pit Rookie");
    const defs = defsOf(discipline, riposte, unit);
    const game = makeGame({ p1: { hand: [discipline.id, riposte.id], base: [unit.id] } }, defs);
    game.play(discipline.id);
    if (game.state.pendingDecision) game.decide([namedIn(game, "p1", "base", unit.id)[0]!]);
    const all = choices(game);
    expect(all.filter((intent) => intent.type === "playCard")).toHaveLength(0);
  });

  // A habilidade não é carta na view: o filtro "enemy" do Not So Fast já diz de quem é.
  it("still counters an enemy ability that chooses a friendly unit", () => {
    const notSoFast = free("Not So Fast");
    const poro = free("Daring Poro");
    const probe: CardDefinition = {
      ...free("Pit Rookie"),
      id: "ability-probe",
      name: "Ability Probe",
      abilities: [
        {
          id: "shoot",
          kind: "activated",
          cost: { exhaustSelf: true },
          effect: {
            kind: "sequence",
            steps: [
              {
                kind: "choose",
                filter: { type: "unit", controller: "enemy" },
                count: { exact: 1 },
                bind: "unit",
              },
              { kind: "deal", target: { bound: "unit" }, amount: 2 },
            ],
          },
        },
      ],
    };
    const defs = defsOf(notSoFast, poro, probe);
    const game = makeGame(
      { p1: { hand: [notSoFast.id], base: [poro.id] }, p2: { base: [probe.id] } },
      defs,
    );
    const [shooter] = namedIn(game, "p2", "base", probe.id);
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    game.apply({ type: "activateAbility", seat: "p2", sourceId: shooter!, abilityId: "shoot" });
    game.apply({ type: "passPriority", seat: "p2" });
    const bot = createHeuristicBot();
    const intent = bot.choose(
      botInput(game.state, "p1", game.defs, {
        rng: botRng(1, "p1", game.state.seq),
        rules: DEFAULT_RULES,
      }),
    );
    expect(intent.type).toBe("playCard");
  });
});
