import { describe, expect, it } from "vitest";
import { cardArtChoices, findCatalogCard, getCardCatalog, type DeckList } from "@/lib/sim/cards";
import { SCENARIOS } from "@/lib/sim/client/scenarios";
import { DEFAULT_MATCH_COSMETICS } from "@/lib/sim/client/table-decor";
import {
  DeckChoiceError,
  MatchSession,
  PROTOCOL_VERSION,
  parseClientMessage,
  parseServerMessage,
  resolveDeckChoice,
} from "@/lib/sim/online";

const catalog = getCardCatalog();

function legalList(): DeckList {
  const picks = catalog
    .filter(
      (card) =>
        (card.type === "unit" || card.type === "gear" || card.type === "spell") &&
        card.supertype === null &&
        card.domains.length > 0 &&
        card.domains.every((domain) => domain === "fury" || domain === "chaos"),
    )
    .slice(0, 13)
    .map((card) => card.name);
  const main = [...new Set(["Vi - Destructive", ...picks])].slice(0, 13);
  return {
    legend: "Annie - Dark Child",
    champion: "Annie - Fiery",
    mainDeck: main.map((name) => ({ name, count: 3 })),
    runes: [
      { name: "Fury Rune", count: 6 },
      { name: "Chaos Rune", count: 6 },
    ],
    battlefields: ["Void Gate", "Windswept Hillock", "Grove of the God-Willow"],
  };
}

describe("online cosmetics protocol (#1019)", () => {
  it("accepts closed-enum seat cosmetics and alt art print ids on deck choices", async () => {
    const parsed = parseClientMessage({
      type: "hello",
      v: PROTOCOL_VERSION,
      action: "create",
      deck: {
        kind: "list",
        list: legalList(),
        cosmetics: { playmat: "playmat-fury", cardback: "cardback-chaos" },
        cardArts: { "Vi - Destructive": "pr-036a-298" },
      },
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok || parsed.message.type !== "hello") throw new Error("expected hello");
    const choice = parsed.message.deck!;
    expect(choice.cosmetics).toEqual({ playmat: "playmat-fury", cardback: "cardback-chaos" });
    const resolved = await resolveDeckChoice(choice);
    expect(resolved.cosmetics).toEqual({ playmat: "playmat-fury", cardback: "cardback-chaos" });
    expect(resolved.cardArts).toEqual({ "Vi - Destructive": "pr-036a-298" });
  });

  it("rejects arbitrary URLs, unknown enums and writes outside the deck", async () => {
    const badPlaymat = parseClientMessage({
      type: "hello",
      v: PROTOCOL_VERSION,
      action: "create",
      deck: {
        kind: "starter",
        id: "annie",
        cosmetics: { playmat: "https://evil.example/mat.svg", cardback: "cardback-fury" },
      },
    });
    expect(badPlaymat.ok).toBe(false);
    const badCardback = parseClientMessage({
      type: "hello",
      v: PROTOCOL_VERSION,
      action: "create",
      deck: {
        kind: "starter",
        id: "annie",
        cosmetics: { playmat: "playmat-fury", cardback: "../back.svg" },
      },
    });
    expect(badCardback.ok).toBe(false);
    await expect(
      resolveDeckChoice({
        kind: "list",
        list: legalList(),
        cardArts: { "Vi - Destructive": "https://evil.example/vi.webp" },
      }),
    ).rejects.toBeInstanceOf(DeckChoiceError);
    await expect(
      resolveDeckChoice({
        kind: "list",
        list: legalList(),
        cardArts: { "Garen - Rugged": "ogn-003-298" },
      }),
    ).rejects.toThrow(/not in this deck/);
  });

  it("always includes literal cosmetics for legacy/default choices", async () => {
    const resolved = await resolveDeckChoice({ kind: "starter", id: "annie" });
    expect(resolved.cosmetics).toEqual({
      playmat: "playmat-archive-gold",
      cardback: "cardback-archive-gold",
    });
    expect(resolved.cardArts).toEqual({});
  });

  it("keeps the snapshot backwards-compatible and validates alt art maps", () => {
    const snapshot = {
      matchId: "m1",
      seq: 0,
      view: {},
      defs: {},
      legal: [],
      log: [],
      clocks: { actionDeadlineAt: {}, disconnectDeadlineAt: {} },
      presence: {
        seats: { p1: { connected: true, name: "A" }, p2: { connected: true, name: "B" } },
        spectators: 0,
      },
      rematch: { status: "idle", votes: [] },
      practice: false,
      history: { canUndo: false, canRedo: false, position: 0, total: 0 },
      mode: "casual",
    };
    const parsed = parseServerMessage({
      type: "matchStart",
      v: PROTOCOL_VERSION,
      snapshot: { ...snapshot, cosmetics: DEFAULT_MATCH_COSMETICS, altArt: { p1: {}, p2: {} } },
    });
    expect(parsed.ok).toBe(true);
    const legacy = parseServerMessage({ type: "matchStart", v: PROTOCOL_VERSION, snapshot });
    expect(legacy.ok).toBe(true);
    const bad = parseServerMessage({
      type: "matchStart",
      v: PROTOCOL_VERSION,
      snapshot: { ...snapshot, altArt: { p1: { X: "data:image/png;base64,aaa" }, p2: {} } },
    });
    expect(bad.ok).toBe(false);
  });
});

function altFor(name: string): { readonly url: string; readonly printId: string } | null {
  const card = findCatalogCard(name);
  if (!card) return null;
  const alt = cardArtChoices(card).alternates.find((option) => option.artUrl !== null);
  if (alt) return { url: alt.artUrl!, printId: alt.printId };
  const lead = card.prints[0];
  const url = lead ? (lead.artUrl ?? card.imageUrl) : null;
  return lead && url ? { url, printId: lead.riftbound_id } : null;
}

describe("online alt art privacy (#1019)", () => {
  it("hides the opponent's alt art until the card is visible; spectator open-hand sees it", () => {
    const scenario = SCENARIOS["incinerate"];
    const defs = scenario.defs;
    const make = (cardArts: Record<"p1" | "p2", Record<string, string>>) =>
      MatchSession.fromConfig(scenario.config, defs, undefined, {
        matchId: "cosmetics-privacy",
        initialIntents: scenario.intents,
        cosmetics: {
          p1: { playmat: "playmat-fury", cardback: "cardback-chaos" },
          p2: { playmat: "playmat-calm", cardback: "cardback-mind" },
        },
        cardArts,
      });
    const probe = make({ p1: {}, p2: {} });
    let p1Name = "";
    let p1Alt: { url: string; printId: string } | null = null;
    for (const id of [...probe.state.players.p1.hand, ...probe.state.players.p1.base]) {
      const def = defs[probe.state.cards[id]!.defId];
      const found = def ? altFor(def.name) : null;
      if (def && found) {
        p1Name = def.name;
        p1Alt = found;
        break;
      }
    }
    let p2Name = "";
    let p2Alt: { url: string; printId: string } | null = null;
    for (const id of probe.state.players.p2.hand) {
      const def = defs[probe.state.cards[id]!.defId];
      const found = def ? altFor(def.name) : null;
      if (def && found) {
        p2Name = def.name;
        p2Alt = found;
        break;
      }
    }
    expect(p1Alt, "p1 has a visible card art URL").not.toBeNull();
    expect(p2Alt, "p2 has a hidden card art URL").not.toBeNull();
    expect(p1Name).not.toBe(p2Name);
    const fresh = make({
      p1: { [p2Name]: p2Alt!.printId, [p1Name]: p1Alt!.printId },
      p2: { [p2Name]: p2Alt!.printId },
    });
    const snapshot = fresh.snapshotFor("p1");
    expect(snapshot.cosmetics).toEqual({
      p1: { playmat: "playmat-fury", cardback: "cardback-chaos" },
      p2: { playmat: "playmat-calm", cardback: "cardback-mind" },
    });
    expect(snapshot.altArt?.p1[p1Name]).toBe(p1Alt!.url);
    expect(snapshot.altArt?.p1[p2Name]).toBeUndefined();
    // Opponent's hidden hand card: no URL in the p2 map or anywhere in the frame.
    expect(snapshot.altArt?.p2[p2Name]).toBeUndefined();
    expect(JSON.stringify(snapshot)).not.toContain(p2Alt!.url);
    const spectator = fresh.snapshotForSpectator();
    expect(spectator.altArt?.p2[p2Name]).toBe(p2Alt!.url);
    expect(spectator.altArt?.p1[p1Name]).toBe(p1Alt!.url);
    const delta = fresh.incrementalStateFor("p1", snapshot.defs);
    expect(delta.altArt?.p2[p2Name]).toBeUndefined();
    expect(JSON.stringify(delta)).not.toContain(p2Alt!.url);
    const roundTrip = parseServerMessage({
      type: "stateSync",
      v: PROTOCOL_VERSION,
      snapshot,
    });
    expect(roundTrip.ok).toBe(true);
  });
});
