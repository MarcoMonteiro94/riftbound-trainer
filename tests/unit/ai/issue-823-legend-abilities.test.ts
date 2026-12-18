import { describe, expect, it } from "vitest";
import {
  botInput,
  botRng,
  createHeuristicBot,
  DEFAULT_HEURISTIC_WEIGHTS,
  heuristicBot,
} from "@/lib/sim/ai";
import { moveCard } from "@/lib/sim/engine";
import { def, defsOf, makeGame, namedIn } from "../scripts/lot-308/helpers";
import { bodyRune } from "../scripts/lot-327/helpers";

const viktor = def("Viktor - Herald of the Arcane");
const azir = def("Azir - Emperor of the Sands");
const akali = def("Akali - Rogue Assassin");
const assemblyRig = def("Assembly Rig");
const sergeant = def("Vanguard Sergeant");
const poro = def("Daring Poro");
const shield = def("Doran's Shield");
const furyRune = def("Fury Rune");
const defs = defsOf(viktor, azir, akali, assemblyRig, sergeant, poro, shield, bodyRune, furyRune);

type Game = ReturnType<typeof makeGame>;

function choose(game: Game, bot = heuristicBot) {
  const input = botInput(game.state, "p1", game.defs, {
    rng: botRng(1, "p1", game.state.seq),
  });
  return { input, intent: bot.choose(input) };
}

/** Akali in a showdown with a friendly unit on the battlefield, ready to use the action. */
function akaliInShowdown(): Game {
  const game = makeGame(
    {
      p1: { legend: akali.id, base: [sergeant.id] },
      p2: { base: [poro.id] },
    },
    defs,
  );
  const [ally] = namedIn(game, "p1", "base", sergeant.id);
  const [enemy] = namedIn(game, "p2", "base", poro.id);
  const field = game.state.battlefields[0]!;
  game.edit((draft) => {
    draft.battlefields[0]!.units.push(enemy!);
    draft.players.p2.base = draft.players.p2.base.filter((id) => id !== enemy);
    draft.battlefields[0]!.controller = "p2";
    draft.cards[field.card]!.controller = "p2";
  });
  game.apply({
    type: "standardMove",
    seat: "p1",
    unitIds: [ally!],
    destination: { kind: "battlefield", id: field.card },
  });
  game.edit((draft) => {
    draft.cards[ally!]!.exhausted = true;
    draft.chain.priority = "p1";
  });
  return game;
}

describe("#823: the bot values self-costed Legend abilities by their effect and all costs", () => {
  it("activates Viktor's playRecruit instead of ending the turn with 1 ready Rune", () => {
    const game = makeGame({ p1: { legend: viktor.id, runes: [bodyRune.id] }, p2: {} }, defs);
    const { input, intent } = choose(game);
    expect(
      input.legal.some(
        (legal) => legal.type === "activateAbility" && legal.abilityId === "playRecruit",
      ),
    ).toBe(true);
    expect(intent).toMatchObject({ type: "activateAbility", abilityId: "playRecruit" });
  });

  it("does not activate Viktor's playRecruit when it cannot pay the Energy", () => {
    const game = makeGame({ p1: { legend: viktor.id }, p2: {} }, defs);
    const { input, intent } = choose(game);
    expect(input.legal.some((legal) => legal.type === "activateAbility")).toBe(false);
    expect(intent.type).not.toBe("activateAbility");
  });

  it("activates Azir's Sand Soldier ability after an Equipment was played this turn", () => {
    const game = makeGame(
      { p1: { legend: azir.id, base: [shield.id], runes: [bodyRune.id] }, p2: {} },
      defs,
    );
    game.edit((draft) => {
      draft.turnCounters.events["playedTag:Equipment"] = { p1: 1, p2: 0 };
    });
    const { input, intent } = choose(game);
    expect(
      input.legal.some(
        (legal) =>
          legal.type === "activateAbility" && legal.abilityId === "playSandSoldierAfterEquipment",
      ),
    ).toBe(true);
    expect(intent).toMatchObject({
      type: "activateAbility",
      abilityId: "playSandSoldierAfterEquipment",
    });
  });

  it("does not activate Azir's Sand Soldier ability before an Equipment is played", () => {
    const game = makeGame({ p1: { legend: azir.id, runes: [bodyRune.id] }, p2: {} }, defs);
    const { input, intent } = choose(game);
    expect(input.legal.some((legal) => legal.type === "activateAbility")).toBe(false);
    expect(intent.type).not.toBe("activateAbility");
  });

  it("activates Akali's move-from-showdown ability in a showdown", () => {
    const game = akaliInShowdown();
    const { input, intent } = choose(game);
    expect(
      input.legal.some(
        (legal) => legal.type === "activateAbility" && legal.abilityId === "moveFromShowdown",
      ),
    ).toBe(true);
    expect(intent).toMatchObject({ type: "activateAbility", abilityId: "moveFromShowdown" });
  });

  it("does not activate Akali's ability outside a showdown", () => {
    const game = makeGame({ p1: { legend: akali.id, base: [sergeant.id] }, p2: {} }, defs);
    const { input, intent } = choose(game);
    expect(input.legal.some((legal) => legal.type === "activateAbility")).toBe(false);
    expect(intent.type).not.toBe("activateAbility");
  });

  it("subtracts the Power cost of a self-costed ability", () => {
    const game = makeGame(
      {
        p1: {
          base: [assemblyRig.id],
          hand: [poro.id],
          runes: [furyRune.id, furyRune.id],
        },
        p2: { mainDeck: Array<string>(6).fill(poro.id) },
      },
      defs,
    );
    const rig = game.state.players.p1.base.find(
      (id) => game.state.cards[id]!.defId === assemblyRig.id,
    )!;
    const unit = game.state.players.p1.hand[0]!;
    game.edit((draft) => {
      moveCard(draft, unit, { zone: "trash", seat: "p1" });
      draft.cards[rig]!.exhausted = false;
    });
    const expensivePower = createHeuristicBot({ ...DEFAULT_HEURISTIC_WEIGHTS, power: 5 });
    const { input, intent } = choose(game, expensivePower);
    expect(
      input.legal.some(
        (legal) => legal.type === "activateAbility" && legal.abilityId === "recyclePlayMech",
      ),
    ).toBe(true);
    // The effect (a 3 Might token) is worth more than its 1 Energy, but not its Fury Power.
    expect(intent.type).not.toBe("activateAbility");
  });
});
