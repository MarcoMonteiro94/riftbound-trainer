import { describe, expect, it } from "vitest";
import { assertConservation, legalIntents, moveCard, tokenDefinitionId } from "@/lib/sim/engine";
import { botInput, botRng, createHeuristicBot } from "@/lib/sim/ai";
import { defsOf, free, makeGame, namedIn, placeAt } from "./lot-330/helpers";

const baron = free("Baron Nashor");
const poro = free("Daring Poro");
const gust = free("Gust");
const incinerate = free("Incinerate");

type Side = "p1" | "p2";

/** p1 plays Incinerate; returns the defIds the target prompt offers, with Baron placed on `baronSide`. */
function offeredDefs(baronSide: Side): string[] {
  const game = makeGame(
    {
      p1: {
        hand: [incinerate.id],
        base: baronSide === "p1" ? [baron.id, poro.id, poro.id] : [],
        mainDeck: Array<string>(8).fill(gust.id),
      },
      p2: {
        base: baronSide === "p2" ? [baron.id, poro.id, poro.id] : [],
        mainDeck: Array<string>(8).fill(gust.id),
      },
    },
    defsOf(baron, poro, gust, incinerate),
  );
  for (const side of ["p1", "p2"] as const) {
    const ids = [baron.id, poro.id].flatMap((def) => namedIn(game, side, "base", def));
    if (ids.length > 0) placeAt(game, 0, side, ids);
  }
  game.play(incinerate.id);
  const options = (game.state.pendingDecision as { options?: readonly string[] } | null)?.options;
  assertConservation(game.state);
  return (options ?? []).map((id) => game.state.cards[id as never]!.defId);
}

describe("#780: Baron Nashor can't be targeted by enemy spells", () => {
  it("an enemy spell can choose the other unit but never Baron Nashor", () => {
    const defs = offeredDefs("p2");
    expect(defs).toContain(poro.id);
    expect(defs).not.toContain(baron.id);
  });

  it("the owner's own spell can still choose Baron Nashor", () => {
    expect(offeredDefs("p1")).toContain(baron.id);
  });
});

describe("#780: the bot plays Baron Nashor and uses the Baron Pit", () => {
  it("plays Baron Nashor from hand, then moves a unit to the Baron Pit", () => {
    const game = makeGame(
      {
        p1: {
          hand: [baron.id],
          base: [poro.id],
          mainDeck: Array<string>(8).fill(gust.id),
        },
        p2: { mainDeck: Array<string>(8).fill(gust.id) },
      },
      defsOf(baron, poro, gust),
    );
    const bot = createHeuristicBot();
    const choose = () =>
      bot.choose(botInput(game.state, "p1", game.defs, { rng: botRng(1, "p1", game.state.seq) }));
    const first = choose();
    expect(first).toMatchObject({ type: "playCard", seat: "p1" });
    game.apply(first);
    for (let guard = 0; guard < 20 && game.state.battlefields.length < 3; guard += 1) {
      const decision = game.state.pendingDecision;
      if (decision) game.decide(decision.kind === "yesNo" ? true : (decision.options as never)[0]);
      else game.passBoth();
    }
    const pit = game.state.battlefields.find(
      (bf) => game.state.cards[bf.card]!.defId === tokenDefinitionId("Baron Pit"),
    );
    expect(pit).toBeDefined();
    expect(pit!.units.map((id) => game.state.cards[id]!.defId)).toContain(baron.id);
    // Baron already holds the Pit, so the bot is free to send the Poro elsewhere; when the Pit is
    // the only way forward the bot has to pick it over ending the turn.
    for (
      let guard = 0;
      guard < 20 &&
      (game.state.showdown || game.state.chain.items.length > 0 || game.state.pendingDecision);
      guard += 1
    ) {
      const decision = game.state.pendingDecision;
      if (decision) {
        game.decide(decision.kind === "yesNo" ? true : (decision.options as never)[0]);
        continue;
      }
      const seat = game.state.showdown?.focus ?? game.state.chain.priority ?? "p1";
      game.apply(
        legalIntents(game.state, seat, game.defs).find(
          (i) => i.type === "passFocus" || i.type === "passPriority",
        )!,
      );
    }
    const poroId = game.state.players.p1.base.find((id) => game.state.cards[id]!.defId === poro.id);
    game.edit((draft) => {
      if (poroId) draft.cards[poroId]!.exhausted = false;
    });
    // Baron leaves the Pit (it was bounced, say): the Pit is open and worth taking again.
    const baronId = pit!.units.find((id) => game.state.cards[id]!.defId === baron.id)!;
    game.edit((draft) => {
      moveCard(draft, baronId, { zone: "base", seat: "p1" });
    });
    const legal = legalIntents(game.state, "p1", game.defs);
    const toPit = legal.filter(
      (intent) =>
        intent.type === "standardMove" &&
        intent.destination.kind === "battlefield" &&
        intent.destination.id === pit!.card,
    );
    expect(toPit.length).toBeGreaterThan(0);
    const input = botInput(game.state, "p1", game.defs, { rng: botRng(1, "p1", game.state.seq) });
    const picked = bot.choose({
      ...input,
      legal: legal.filter((i) => toPit.includes(i) || i.type === "endTurn"),
    });
    expect(picked.type).toBe("standardMove");
  });
});
