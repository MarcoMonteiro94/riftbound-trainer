import { describe, expect, it } from "vitest";
import { cardIdOf, STARTER_DECKS, starterMatchSetup } from "@/lib/sim/cards";
import { hashState } from "@/lib/sim/engine";
import {
  createMatchController,
  createScenarioController,
  type SavedPracticeDeck,
} from "@/lib/sim/client";
import {
  MAX_SEED,
  botLevelLabel,
  createPracticeController,
  levelOf,
  opponentOf,
  parsePracticeParams,
  practiceSourceLabel,
  type PracticeSetup,
  practiceHref,
  practiceSetupHref,
  randomSeed,
  withStoredLevel,
} from "@/app/practice/practice-params";

const params = (query: string) => parsePracticeParams(new URLSearchParams(query));

describe("vs", () => {
  it("a seeded match plays the bot by default, hot-seat on request", () => {
    expect(opponentOf(params("seed=1") as PracticeSetup)).toBe("bot");
    expect(params("seed=1&vs=hotseat")).toEqual({ kind: "seed", seed: 1, vs: "hotseat" });
    expect(opponentOf(params("seed=1&vs=bot") as PracticeSetup)).toBe("bot");
  });

  it("a scenario is hot-seat unless it asks for the bot", () => {
    expect(opponentOf(params("scenario=main-phase") as PracticeSetup)).toBe("hotseat");
    expect(params("scenario=main-phase&vs=bot")).toEqual({
      kind: "scenario",
      id: "main-phase",
      vs: "bot",
    });
  });

  it("rejects an unknown opponent", () => {
    expect(params("seed=1&vs=cpu")).toMatchObject({ kind: "invalid" });
  });

  it("practiceHref leaves the default bot out and keeps hot-seat", () => {
    expect(practiceHref(3, undefined, "bot")).toBe("/practice?seed=3");
    expect(practiceHref(3, undefined, "hotseat")).toBe("/practice?seed=3&vs=hotseat");
  });
});

describe("bot level in the query string", () => {
  it("reads ?level= for a seeded match or a scenario", () => {
    expect(params("seed=1&level=dificil")).toEqual({ kind: "seed", seed: 1, level: "dificil" });
    expect(params("scenario=opponent-turn&vs=bot&level=facil")).toEqual({
      kind: "scenario",
      id: "opponent-turn",
      vs: "bot",
      level: "facil",
    });
  });

  it("normal is the default and the stored level fills in a URL without one", () => {
    const plain = params("seed=1") as PracticeSetup;
    expect(levelOf(plain)).toBe("normal");
    expect(levelOf(withStoredLevel(plain, "mestre"))).toBe("mestre");
    expect(levelOf(params("seed=1&level=facil") as PracticeSetup, "mestre")).toBe("facil");
  });

  it("rejects an unknown level, naming the known ones", () => {
    const setup = params("seed=1&level=expert");
    expect(setup).toMatchObject({ kind: "invalid" });
    if (setup.kind === "invalid") {
      expect(setup.reason).toContain("expert");
      expect(setup.reason).toContain("facil");
    }
  });

  it("shows an English label for each level", () => {
    expect(botLevelLabel("facil")).toBe("Easy");
    expect(botLevelLabel("dificil")).toBe("Hard");
  });

  it("practiceHref keeps the default level out and puts a chosen one against the bot", () => {
    expect(practiceHref(3, undefined, "bot", "normal")).toBe("/practice?seed=3");
    expect(practiceHref(3, undefined, "bot", "dificil")).toBe("/practice?seed=3&level=dificil");
    expect(practiceHref(3, undefined, "hotseat", "dificil")).toBe("/practice?seed=3&vs=hotseat");
  });

  it("practiceSetupHref round-trips the level for a seed or a scenario", () => {
    expect(practiceSetupHref({ kind: "seed", seed: 3, level: "mestre" })).toBe(
      "/practice?seed=3&level=mestre",
    );
    expect(
      practiceSetupHref({ kind: "scenario", id: "opponent-turn", vs: "bot", level: "facil" }),
    ).toBe("/practice?scenario=opponent-turn&vs=bot&level=facil");
    expect(practiceSetupHref({ kind: "scenario", id: "opponent-turn", level: "facil" })).toBe(
      "/practice?scenario=opponent-turn",
    );
  });
});

describe("parsePracticeParams", () => {
  it("reads ?seed= as a match seed", () => {
    expect(params("seed=1")).toEqual({ kind: "seed", seed: 1 });
    expect(params(`seed=${MAX_SEED}`)).toEqual({ kind: "seed", seed: MAX_SEED });
  });

  it("asks for a seed when there is none", () => {
    expect(params("")).toEqual({ kind: "missing-seed" });
    expect(params("seed=")).toEqual({ kind: "missing-seed" });
  });

  it.each(["abc", "-1", "1.5", "1e3", " 2", String(MAX_SEED + 1)])(
    "rejects the seed %j",
    (seed) => {
      const setup = params(`seed=${encodeURIComponent(seed)}`);
      expect(setup.kind).toBe("invalid");
    },
  );

  it("reads ?scenario= and lets it win over ?seed= (a scenario has its own seed)", () => {
    expect(params("scenario=main-phase")).toEqual({ kind: "scenario", id: "main-phase" });
    expect(params("scenario=opening&seed=3")).toEqual({ kind: "scenario", id: "opening" });
  });

  it("rejects an unknown scenario", () => {
    const setup = params("scenario=nope");
    expect(setup).toMatchObject({ kind: "invalid" });
    if (setup.kind === "invalid") expect(setup.reason).toContain("nope");
  });
});

describe("decks in the query string", () => {
  it("reads ?p1= and ?p2= as each side's deck, the other keeping its default", () => {
    expect(params("seed=4&p1=garen&p2=annie")).toEqual({
      kind: "seed",
      seed: 4,
      decks: { p1: "garen", p2: "annie" },
    });
    expect(params("seed=4&p2=annie")).toEqual({
      kind: "seed",
      seed: 4,
      decks: { p1: "annie", p2: "annie" },
    });
  });

  it("rejects an unknown deck, naming the side", () => {
    const setup = params("seed=4&p2=nope");
    expect(setup).toMatchObject({ kind: "invalid" });
    if (setup.kind === "invalid") {
      expect(setup.reason).toContain("nope");
      expect(setup.reason).toContain("Player 2");
    }
  });

  it("practiceHref links back to the same setup, defaults left out", () => {
    expect(practiceHref(12)).toBe("/practice?seed=12");
    expect(practiceHref(12, { p1: "annie", p2: "garen" })).toBe("/practice?seed=12");
    const href = practiceHref(12, { p1: "garen", p2: "annie" });
    expect(href).toBe("/practice?seed=12&p1=garen&p2=annie");
    expect(params(href.split("?")[1]!)).toEqual({
      kind: "seed",
      seed: 12,
      decks: { p1: "garen", p2: "annie" },
    });
  });

  it("the chosen decks reach the match", () => {
    const controller = createPracticeController({
      kind: "seed",
      seed: 4,
      decks: { p1: "garen", p2: "garen" },
    });
    const state = controller.getState();
    const garen = STARTER_DECKS.find((deck) => deck.id === "garen")!;
    const names = new Set(
      [garen.legend, garen.champion, ...garen.mainDeck.map((entry) => entry.name)].map(cardIdOf),
    );
    for (const seat of ["p1", "p2"] as const) {
      for (const id of state.players[seat].hand) {
        expect(names.has(state.cards[id]!.defId)).toBe(true);
      }
    }
  });
});

describe("createPracticeController", () => {
  it("the same seed gives the same match", () => {
    const a = createPracticeController({ kind: "seed", seed: 1, setup: "auto" });
    const b = createPracticeController({ kind: "seed", seed: 1, setup: "auto" });
    expect(hashState(a.getState())).toBe(hashState(b.getState()));
    expect(a.viewer).toBe("p1");
    expect(a.getState().battlefields.length).toBeGreaterThan(0);
  });

  it("a seeded match defaults to the real starters (Annie × Garen)", () => {
    const controller = createPracticeController({ kind: "seed", seed: 1, setup: "auto" });
    const reference = createMatchController({
      ...starterMatchSetup(1),
      viewer: "p1",
    });
    expect(hashState(controller.getState())).toBe(hashState(reference.getState()));
    const state = controller.getState();
    const annie = STARTER_DECKS.find((deck) => deck.id === "annie")!;
    const garen = STARTER_DECKS.find((deck) => deck.id === "garen")!;
    const namesOf = (deck: typeof annie) =>
      new Set(
        [deck.legend, deck.champion, ...deck.mainDeck.map((entry) => entry.name)].map(cardIdOf),
      );
    for (const id of state.players.p1.hand) {
      expect(namesOf(annie).has(state.cards[id]!.defId)).toBe(true);
    }
    for (const id of state.players.p2.hand) {
      expect(namesOf(garen).has(state.cards[id]!.defId)).toBe(true);
    }
  });

  it("different seeds give different matches", () => {
    const a = createPracticeController({ kind: "seed", seed: 1, setup: "auto" });
    const b = createPracticeController({ kind: "seed", seed: 2, setup: "auto" });
    expect(hashState(a.getState())).not.toBe(hashState(b.getState()));
  });

  it("a scenario loads its prefix, like createScenarioController", () => {
    const controller = createPracticeController({ kind: "scenario", id: "opponent-turn" });
    const reference = createScenarioController("opponent-turn");
    expect(controller.getState().seq).toBe(reference.getState().seq);
    expect(controller.getState().seq).toBeGreaterThan(0);
    expect(hashState(controller.getState())).toBe(hashState(reference.getState()));
  });
});

describe("randomSeed", () => {
  it("maps the random source onto 0..MAX_SEED", () => {
    expect(randomSeed(() => 0)).toBe(0);
    expect(randomSeed(() => 0.999999999999)).toBe(MAX_SEED);
    const seed = randomSeed();
    expect(Number.isInteger(seed)).toBe(true);
    expect(seed).toBeGreaterThanOrEqual(0);
    expect(seed).toBeLessThanOrEqual(MAX_SEED);
  });
});

describe("practiceSourceLabel", () => {
  const saved = (id: string, name: string) =>
    ({ id, name, list: {}, defs: {}, unscriptedCount: 0 }) as unknown as SavedPracticeDeck;

  it("shows the deck name with the seed for a saved deck", () => {
    expect(
      practiceSourceLabel({ kind: "seed", seed: 7, decks: { p1: "deck-1", p2: "garen" } }, [
        saved("deck-1", "My Annie"),
      ]),
    ).toBe("My Annie · Seed 7");
  });

  it("shows the starter name and keeps scenarios as they were", () => {
    expect(practiceSourceLabel({ kind: "seed", seed: 1, setup: "auto" })).toBe(
      "Annie – Dark Child · Seed 1",
    );
    expect(practiceSourceLabel({ kind: "scenario", id: "main-phase" })).toBe("Scenario main-phase");
  });
});

describe("interactive setup param (#606)", () => {
  it("is the default against the bot unless the First Player is fixed or setup=auto", () => {
    const phase = (setup: Parameters<typeof createPracticeController>[0]) =>
      createPracticeController(setup).getState().turn.phase;
    expect(phase({ kind: "seed", seed: 1 })).toBe("battlefield");
    expect(phase({ kind: "seed", seed: 1, setup: "auto" })).toBe("mulligan");
    expect(phase({ kind: "seed", seed: 1, first: "p2" })).toBe("mulligan");
    expect(phase({ kind: "seed", seed: 1, vs: "hotseat" })).toBe("mulligan");
  });

  it("reads ?setup=interactive, rejects other values and keeps it in the replay link", () => {
    expect(params("seed=3&setup=interactive")).toEqual({
      kind: "seed",
      seed: 3,
      setup: "interactive",
    });
    expect(params("seed=3&setup=auto")).toEqual({ kind: "seed", seed: 3, setup: "auto" });
    expect(params("seed=3&setup=nope")).toMatchObject({ kind: "invalid" });
    expect(params("seed=3")).toEqual({ kind: "seed", seed: 3 });
    expect(practiceHref(3, undefined, "bot", "normal", undefined, "interactive")).toBe(
      "/practice?seed=3&setup=interactive",
    );
  });
});
