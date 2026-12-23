import { describe, expect, it } from "vitest";
import { hashState, type CardDefinition, type CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  attack,
  defsOf,
  driveWith,
  free,
  makeGame,
  namedIn,
  placeAt,
  settle,
  type Game,
} from "../lot-336/helpers";

const reksai = free("Rek'Sai - Swarm Queen");
const poro = free("Daring Poro");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const spark: CardDefinition = {
  id: "spark-test",
  name: "Spark Test",
  type: "spell",
  domains: ["chaos"],
  energyCost: 0,
  powerCost: [],
  tags: [],
};
const defs = defsOf(reksai, poro, sergeant, gust, spark);

function stage(deck: readonly string[] = [poro.id, gust.id, poro.id, gust.id]) {
  const game = makeGame(
    {
      p1: { base: [reksai.id], mainDeck: deck },
      p2: { base: [sergeant.id], mainDeck: Array<string>(5).fill(gust.id) },
    },
    defs,
  );
  const [attacker] = namedIn(game, "p1", "base", reksai.id);
  const [defender] = namedIn(game, "p2", "base", sergeant.id);
  placeAt(game, 0, "p2", [defender!]);
  attack(game, [attacker!]);
  settle(game);
  return game;
}

function drive(
  game: Game,
  handlers: {
    optional?: boolean;
    play?: boolean;
    pick?: (options: readonly CardInstanceId[]) => CardInstanceId;
    location?: (options: readonly string[]) => string;
  } = {},
) {
  let yesNoSeen = 0;
  driveWith(game, (decision) => {
    if (decision.kind === "yesNo") {
      const first = yesNoSeen === 0;
      yesNoSeen += 1;
      return first ? (handlers.optional ?? true) : (handlers.play ?? true);
    }
    if (decision.kind === "chooseObjects") {
      const options = decision.options as readonly CardInstanceId[];
      // "You may banish one": choosing none declines the play.
      if (handlers.play === false) return [];
      return [handlers.pick ? handlers.pick(options) : options[0]!];
    }
    if (decision.kind === "chooseLocation") {
      const options = decision.options as readonly string[];
      return handlers.location ? handlers.location(options) : options[0]!;
    }
    if (decision.kind === "orderItems") return decision.options as string[];
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
}

describe("Rek'Sai - Swarm Queen: when I attack, may reveal top 2, may play one, recycle the rest, and a unit may be played here.", () => {
  it("is registered with the attack trigger, reveal, play and recycle steps", () => {
    expect(CARD_SCRIPTS["Rek'Sai - Swarm Queen"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "combatStarted", role: "attacker", filter: { self: true } },
      optional: true,
      effect: {
        kind: "sequence",
        steps: [
          { kind: "reveal", amount: 2, bind: "revealed" },
          { kind: "chooseFromLooked", count: { upTo: 1 } },
          { kind: "banish" },
          { kind: "playCardFrom", from: "banishment" },
          { kind: "recycle", target: { bound: "revealed" } },
        ],
      },
    });
  });

  it("declining the optional trigger leaves the deck untouched", () => {
    const game = stage();
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    game.decide(false);
    driveWith(game, (decision) => {
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(game.state.players.p1.mainDeck).toHaveLength(4);
    expect(namedIn(game, "p1", "base", poro.id)).toHaveLength(0);
  });

  it("plays a revealed unit to the source's battlefield ('here') even when the opponent controls it, then recycles the rest", () => {
    const game = stage([poro.id, gust.id, poro.id, gust.id]);
    const field = game.state.battlefields[0]!.card;
    drive(game, {
      pick: (options) =>
        options.find((id) => game.state.cards[id]!.defId === poro.id) ?? options[0]!,
      location: (options) => {
        expect(options).toContain(String(field));
        return String(field);
      },
    });
    const here = game.state.battlefields[0]!.units.filter(
      (id) => game.state.cards[id]!.defId === poro.id,
    );
    expect(here).toHaveLength(1);
    expect(game.state.cards[here[0]!]!.controller).toBe("p1");
    expect(namedIn(game, "p1", "base", poro.id)).toHaveLength(0);
    const deck = game.state.players.p1.mainDeck;
    expect(deck).toHaveLength(3);
    expect(game.state.cards[deck.at(-1)!]!.defId).toBe(gust.id);
  });

  it("may decline to play one and recycles both revealed cards", () => {
    const game = stage([poro.id, gust.id, poro.id, gust.id]);
    drive(game, { play: false });
    const deck = game.state.players.p1.mainDeck;
    expect(deck).toHaveLength(4);
    expect(new Set(deck.slice(2).map((id) => game.state.cards[id]!.defId))).toEqual(
      new Set([poro.id, gust.id]),
    );
  });

  it("does not offer 'here' to a revealed spell", () => {
    const game = stage([spark.id, poro.id, gust.id, poro.id]);
    let askedLocation = false;
    drive(game, {
      pick: (options) =>
        options.find((id) => game.state.cards[id]!.defId === spark.id) ?? options[0]!,
      location: (options) => {
        askedLocation = true;
        return options[0]!;
      },
    });
    expect(askedLocation).toBe(false);
    expect(game.state.players.p1.mainDeck).toHaveLength(3);
    expect(game.state.players.p1.hand).toHaveLength(0);
  });

  it("handles an empty deck without error", () => {
    const game = stage([]);
    drive(game, { play: true });
    expect(game.state.players.p1.mainDeck).toHaveLength(0);
  });

  it("is deterministic across replays", () => {
    const run = () => {
      const game = stage([poro.id, gust.id, poro.id, gust.id]);
      const field = game.state.battlefields[0]!.card;
      drive(game, {
        pick: (options) =>
          options.find((id) => game.state.cards[id]!.defId === poro.id) ?? options[0]!,
        location: () => String(field),
      });
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
