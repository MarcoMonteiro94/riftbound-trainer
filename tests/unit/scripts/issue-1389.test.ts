/**
 * #1389, CR 355.2 / 185.2.a / 811.1.d.5: a unit token whose effect names no
 * Location goes to the Base or to a battlefield the controller controls, one
 * choice per token; gear tokens stay in the Base (148.1.a.1).
 */
import { describe, expect, it } from "vitest";
import { botInput, botRng, heuristicBot } from "@/lib/sim/ai";
import catalog from "@/lib/sim/cards/data/catalog.json";
import { legalIntents, locateCard, type CardInstanceId, type Seat } from "@/lib/sim/engine";
import { TOKEN_DEFINITIONS } from "@/lib/sim/cards/tokens";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  becomeField,
  defsOf,
  dummy,
  free,
  hideCard,
  makeGame,
  namedIn,
  placeAt,
  playOut,
  setPool,
  type Game,
} from "./lot-344/helpers";

const ally = dummy("ally", 3);
const enemy = dummy("enemy", 5);
const EXTRA = ["Rockfall Path", "Miss Fortune - Buccaneer"];
const defsFor = (...names: string[]) => defsOf(...[...names, ...EXTRA].map(free), ally, enemy);

/* ------------------------------------------------------------------ */
/*  Printed Location × scripted Location, for every card              */
/* ------------------------------------------------------------------ */

interface TokenStep {
  readonly token: string;
  readonly kind: string;
  readonly location: unknown;
}

/** Every `playToken` / `createToken` step of a script, however deep. */
function tokenSteps(node: unknown, found: TokenStep[] = []): TokenStep[] {
  if (Array.isArray(node)) for (const item of node) tokenSteps(item, found);
  else if (node !== null && typeof node === "object") {
    const step = node as Record<string, unknown>;
    if (step.kind === "playToken" || step.kind === "createToken") {
      found.push(step as unknown as TokenStep);
    }
    for (const value of Object.values(step)) tokenSteps(value, found);
  }
  return found;
}

type Printed = "base" | "here" | "there" | "battlefield" | "none";

/** The Location the card prints in the sentences that create `token`. */
function printedLocations(rulesText: readonly string[], token: string): Set<Printed> {
  const sentences = rulesText
    .join(" ")
    .replace(/:rb_\w+:/g, "")
    .replace(/\([^)]*\)/g, "")
    .split(/(?<=[.:])\s+|—/)
    .flatMap((sentence) => {
      // Only what follows "play": "here" in a trigger condition is not a Location.
      const clause = new RegExp(`(play|create)s? [^,]*${token}s?( (unit|gear))? tokens?.*`, "i");
      return clause.exec(sentence)?.[0] ?? [];
    });
  return new Set(
    sentences.map((sentence): Printed => {
      if (/\b(to|in|into|at) (your|their) base\b/i.test(sentence)) return "base";
      if (/\bhere\b/i.test(sentence)) return "here";
      if (/\bthere\b/i.test(sentence)) return "there";
      if (/\bto a (single )?battlefield\b/i.test(sentence)) return "battlefield";
      return "none";
    }),
  );
}

/** What the script says for a printed Location. */
function scripted(location: unknown): string {
  return typeof location === "string" ? location : JSON.stringify(location);
}

function allowed(printed: Printed, type: "unit" | "gear", location: unknown): boolean {
  const bound = typeof location === "object" && location !== null;
  switch (printed) {
    case "base":
      return location === "base";
    case "here":
      return location === "here";
    case "there":
      return bound || location === "here" || location === "eventBattlefield";
    case "battlefield":
      // The two Bomb scripts ask among the controlled battlefields and the Base (unchanged by
      // #1389: the card prints a Location).
      return (
        location === "chosenBattlefield" || bound || (type === "gear" && location === "chosen")
      );
    case "none":
      // 148.1.a.1: gear only goes to the Base unless an effect says otherwise.
      return location === (type === "gear" ? "base" : "chosen");
  }
}

function tokenTable() {
  const rows: string[] = [];
  const problems: string[] = [];
  for (const card of catalog) {
    const script = CARD_SCRIPTS[card.name];
    if (script === undefined) continue;
    for (const step of tokenSteps(script)) {
      const definition = TOKEN_DEFINITIONS[`token:${step.token}`];
      const type = definition?.type === "gear" ? "gear" : "unit";
      const printed = [...printedLocations(card.rulesText, step.token)];
      const ok = printed.length === 1 && allowed(printed[0]!, type, step.location);
      const row = `${card.name} | ${step.token} (${type}) | printed: ${printed.join("/") || "?"} | script: ${scripted(step.location)}`;
      rows.push(row);
      if (!ok) problems.push(row);
    }
  }
  return { rows: [...new Set(rows)].sort(), problems };
}

describe("every card that creates a unit or gear token", () => {
  it("scripts the Location the card prints (none: a unit is chosen, a gear goes to the Base)", async () => {
    const { rows, problems } = tokenTable();
    expect(problems).toEqual([]);
    expect(rows.length).toBeGreaterThan(90);
    await expect(`${rows.join("\n")}\n`).toMatchFileSnapshot("./issue-1389-token-locations.txt");
  });

  it("fails for a new card without a printed Location that says Base", () => {
    const text = ["Play a 3 :rb_might: Mech unit token."];
    expect([...printedLocations(text, "Mech")]).toEqual(["none"]);
    expect(allowed("none", "unit", "base")).toBe(false);
  });
});

/* ------------------------------------------------------------------ */
/*  Behaviour                                                         */
/* ------------------------------------------------------------------ */

interface Asked {
  readonly seat: Seat;
  readonly options: readonly string[];
}

/** Settles the chain, answering each Location question with `choose`. */
function settle(game: Game, choose: (asked: Asked, index: number) => string = () => "base") {
  const asked: Asked[] = [];
  for (let guard = 0; guard < 60; guard += 1) {
    const decision = game.state.pendingDecision;
    if (decision?.kind === "chooseLocation") {
      const question = { seat: decision.seat, options: decision.options as string[] };
      expect(decision.params).toMatchObject({ play: true });
      asked.push(question);
      game.decide(choose(question, asked.length - 1));
    } else if (decision !== null) {
      if (decision.kind === "chooseObjects") {
        game.decide([(decision.options as CardInstanceId[])[0]!]);
      } else if (decision.kind === "yesNo") {
        game.decide(true);
      } else if (decision.kind === "chooseMode" || decision.kind === "chooseOption") {
        game.decide([(decision.options as string[])[0]!]);
      } else {
        playOut(game);
      }
    } else if (game.state.chain.items.length > 0) {
      game.passBoth();
    } else if (game.state.showdown !== null) {
      const [pass] = (["p1", "p2"] as const).flatMap((seat) =>
        legalIntents(game.state, seat, game.defs).filter((intent) => intent.type === "passFocus"),
      );
      game.apply(pass!);
    } else {
      return asked;
    }
  }
  throw new Error("The game did not settle");
}

function game(name: string, extra: { base?: number; theirs?: number } = {}) {
  const match = makeGame(
    {
      p1: { hand: [free(name).id], base: Array(extra.base ?? 2).fill(ally.id) },
      p2: { base: Array(extra.theirs ?? 2).fill(enemy.id) },
    },
    defsFor(name),
  );
  setPool(match, 10, { chaos: 3, order: 3, calm: 3, mind: 3, fury: 3, body: 3 });
  return match;
}

const control = (match: Game, index: 0 | 1, seat: Seat = "p1") =>
  placeAt(match, index, seat, [
    namedIn(match, seat, "base", seat === "p1" ? ally.id : enemy.id)[0]!,
  ]);

const field = (match: Game, index: 0 | 1) => match.state.battlefields[index]!.card;

const tokensAt = (match: Game, token: string) =>
  Object.values(match.state.cards)
    .filter((card) => card.defId === `token:${token}`)
    .map((card) => {
      const where = locateCard(match.state, card.id);
      if (where?.zone === "base") return `base:${where.seat}`;
      return where?.zone === "battlefield"
        ? match.state.battlefields[where.battlefield]!.card
        : null;
    })
    .filter((where) => where !== null)
    .sort();

const cardOf = (match: Game, name: string) => namedIn(match, "p1", "hand", free(name).id)[0]!;

const play = (match: Game, cardId: CardInstanceId) => {
  const def = match.defs[match.state.cards[cardId]!.defId]!;
  match.apply({
    type: "playCard",
    seat: "p1",
    cardId,
    ...(def.type === "unit" ? { location: { kind: "base", seat: "p1" } as const } : {}),
  });
};

const resolve = (match: Game, name: string, choose?: Parameters<typeof settle>[1]) => {
  play(match, cardOf(match, name));
  return settle(match, choose);
};

describe("Up from the Deep: one Location per Tentacle", () => {
  it("asks each token in turn, among the Base and the battlefields it controls", () => {
    const match = game("Up from the Deep");
    control(match, 0);
    const here = field(match, 0);
    const asked = resolve(match, "Up from the Deep", (_q, i) => (i === 0 ? here : "base"));
    expect(asked).toEqual([
      { seat: "p1", options: ["base", here] },
      { seat: "p1", options: ["base", here] },
    ]);
    expect(tokensAt(match, "Tentacle")).toEqual([here, "base:p1"].sort());
  });

  it("offers both battlefields when it controls both", () => {
    const match = game("Up from the Deep", { base: 3 });
    control(match, 0);
    control(match, 1);
    const asked = resolve(match, "Up from the Deep");
    expect(asked[0]!.options).toEqual(["base", field(match, 0), field(match, 1)]);
  });

  it("goes to the Base without asking when it controls none", () => {
    const match = game("Up from the Deep");
    control(match, 0, "p2");
    expect(resolve(match, "Up from the Deep")).toEqual([]);
    expect(tokensAt(match, "Tentacle")).toEqual(["base:p1", "base:p1"]);
  });

  it("does not offer a battlefield where units can't be played (Rockfall Path)", () => {
    const match = game("Up from the Deep");
    becomeField(match, 0, "Rockfall Path", "p1");
    control(match, 0);
    expect(resolve(match, "Up from the Deep")).toEqual([]);
    expect(tokensAt(match, "Tentacle")).toEqual(["base:p1", "base:p1"]);
  });
});

describe("Locations a permission adds or a restriction removes (355.2)", () => {
  it("offers an open battlefield to a player allowed to play units there", () => {
    const match = game("Up from the Deep");
    const name = "Miss Fortune - Buccaneer";
    match.edit((draft) => {
      draft.cards["miss" as CardInstanceId] = {
        ...draft.cards[draft.players.p1.base[0]!]!,
        id: "miss" as CardInstanceId,
        defId: free(name).id,
      };
      draft.players.p1.base.push("miss" as CardInstanceId);
    });
    const asked = resolve(match, "Up from the Deep", (q) => q.options[1]!);
    expect(asked[0]!.options).toEqual(["base", field(match, 0), field(match, 1)]);
    // A token on an open battlefield contests and conquers it, like a unit played there.
    expect(match.state.battlefields[0]!.controller).toBe("p1");
    expect(match.state.players.p1.points).toBeGreaterThan(0);
  });
});

describe("811.1.d.5: from face down, the unit goes to that battlefield", () => {
  it.each(["Guards!", "Sprite Call"])("%s creates its token there, asking nothing", (name) => {
    const match = game(name);
    control(match, 0);
    const facedown = hideCard(match, "p1", cardOf(match, name));
    play(match, facedown);
    expect(settle(match)).toEqual([]);
    const token = name === "Guards!" ? "Sand Soldier" : "Sprite";
    expect(tokensAt(match, token)).toEqual([field(match, 0)]);
  });

  it.each(["Guards!", "Sprite Call"])(
    "%s creates nothing at Rockfall Path, where units can't be played",
    (name) => {
      const match = game(name);
      control(match, 0);
      const facedown = hideCard(match, "p1", cardOf(match, name));
      becomeField(match, 0, "Rockfall Path", "p1");
      play(match, facedown);
      expect(settle(match)).toEqual([]);
      expect(tokensAt(match, name === "Guards!" ? "Sand Soldier" : "Sprite")).toEqual([]);
    },
  );
});

describe("a Location the card prints still obeys restrictions", () => {
  it("creates no unit here at Rockfall Path (Noxian Drummer moves there)", () => {
    const match = game("Noxian Drummer");
    const drummer = free("Noxian Drummer");
    becomeField(match, 0, "Rockfall Path");
    match.edit((draft) => {
      const id = draft.players.p1.hand[0]!;
      draft.players.p1.hand = [];
      draft.players.p1.base.push(id);
    });
    match.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [namedIn(match, "p1", "base", drummer.id)[0]!],
      destination: { kind: "battlefield", id: field(match, 0) },
    });
    settle(match);
    expect(tokensAt(match, "Recruit")).toEqual([]);
  });
});

describe("they play a token: the player who plays it chooses", () => {
  it("Walking Roost asks the opponent, among the opponent's Locations", () => {
    const match = game("Walking Roost");
    control(match, 0, "p2");
    control(match, 1, "p1");
    play(match, cardOf(match, "Walking Roost"));
    const asked = settle(match, (q) => (q.seat === "p2" ? q.options[1]! : "base"));
    const theirs = asked.filter((q) => q.seat === "p2");
    expect(theirs).toEqual([{ seat: "p2", options: ["base", field(match, 0)] }]);
    expect(tokensAt(match, "Bird")).toEqual([field(match, 0)]);
  });
});

describe("the bots choose where a token goes", () => {
  const botChoice = (match: Game) => {
    play(match, cardOf(match, "Up from the Deep"));
    while (match.state.pendingDecision === null) match.passBoth();
    const input = botInput(match.state, "p1", match.defs, { rng: botRng(1, "p1", 1) });
    const intent = heuristicBot.choose(input);
    return intent.type === "decide" ? intent.answer : intent.type;
  };

  it("reinforces a battlefield that stands up to the threat", () => {
    const match = game("Up from the Deep", { theirs: 0 });
    control(match, 0);
    expect(botChoice(match)).toBe(field(match, 0));
  });

  it("stays in the Base when the battlefield would be lost anyway", () => {
    const match = game("Up from the Deep", { theirs: 4 });
    control(match, 0);
    expect(botChoice(match)).toBe("base");
  });
});
