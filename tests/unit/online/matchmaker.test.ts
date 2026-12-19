import { describe, expect, it } from "vitest";
import { STARTER_DECKS, type DeckList } from "@/lib/sim/cards";
import { DeckChoiceError, type DeckChoice, type GetSavedDeck } from "@/lib/sim/online";
import {
  DEFAULT_TICKET_TTL_MS,
  Matchmaker,
  type MatchmakerEnqueueInput,
  type MatchmakerEnqueueResult,
} from "@/server/online/matchmaker";

function fakeClock(start = 1_000) {
  let current = start;
  return {
    now: () => current,
    advance(ms: number) {
      current += ms;
    },
  };
}

function starterChoice(id: "annie" | "garen" = "annie"): DeckChoice {
  return { kind: "starter", id };
}

function input(
  playerId: string,
  overrides: Partial<MatchmakerEnqueueInput> = {},
): MatchmakerEnqueueInput {
  return {
    playerId,
    name: playerId,
    deck: starterChoice(),
    ...overrides,
  };
}

function starterList(index: number): DeckList {
  const deck = STARTER_DECKS[index]!;
  return {
    legend: deck.legend,
    champion: deck.champion,
    mainDeck: deck.mainDeck.map(({ name, count }) => ({ name, count })),
    runes: deck.runes.map(({ name, count }) => ({ name, count })),
    battlefields: [...deck.battlefields],
  };
}

function illegalList(): DeckList {
  const list = starterList(0);
  return { ...list, mainDeck: list.mainDeck.slice(0, 1) };
}

describe("Matchmaker", () => {
  it("enqueues a ticket with a validated deck and exposes the waiting ticket", async () => {
    const clock = fakeClock();
    const matchmaker = new Matchmaker({ now: clock.now });
    const result = await matchmaker.enqueue(input("alice", { name: "Alice" }));

    expect(result.created).toBe(true);
    expect(result.match).toBeNull();
    expect(result.expired).toEqual([]);
    expect(result.ticket.id).toBeTruthy();
    expect(result.ticket.playerId).toBe("alice");
    expect(result.ticket.name).toBe("Alice");
    expect(result.ticket.enqueuedAt).toBe(1_000);
    expect(result.ticket.expiresAt).toBe(1_000 + DEFAULT_TICKET_TTL_MS);
    expect(result.ticket.deck.summary.name).toBe(STARTER_DECKS[0]!.name);
    expect(result.ticket.deck.summary.legend).toBe(STARTER_DECKS[0]!.legend);
    expect(result.ticket.deck.summary.champion).toBe(STARTER_DECKS[0]!.champion);
    expect(result.ticket.deck.list.legend).toBe(STARTER_DECKS[0]!.legend);
    expect(result.ticket.deck.list.mainDeck).toEqual(STARTER_DECKS[0]!.mainDeck);
    expect(result.ticket.deck.config.battlefields).toHaveLength(3);
    expect(Object.keys(result.ticket.deck.defs).length).toBeGreaterThan(0);

    expect(matchmaker.pendingCount).toBe(1);
    expect(matchmaker.tickets()).toEqual([result.ticket]);
    expect(matchmaker.ticketFor("alice")).toEqual(result.ticket);
    expect(matchmaker.ticketFor("bob")).toBeNull();
  });

  it("defaults a missing name to Player and trims whitespace", async () => {
    const clock = fakeClock();
    const matchmaker = new Matchmaker({ now: clock.now });
    const unnamed = await matchmaker.enqueue(input("alice", { name: undefined }));
    expect(unnamed.ticket.name).toBe("Player");
    const trimmed = await matchmaker.enqueue(input("bob", { name: "  Bob  " }));
    expect(trimmed.ticket.name).toBe("Bob");
  });

  it("requires a non-empty player id", async () => {
    const clock = fakeClock();
    const matchmaker = new Matchmaker({ now: clock.now });
    await expect(matchmaker.enqueue(input(""))).rejects.toThrow("A player id is required");
    await expect(matchmaker.enqueue(input("   "))).rejects.toThrow("A player id is required");
    expect(matchmaker.pendingCount).toBe(0);
  });

  it("pairs two distinct players deterministically, oldest first, and empties the queue", async () => {
    const clock = fakeClock(5_000);
    const matchmaker = new Matchmaker({ now: clock.now });
    const alice = await matchmaker.enqueue(input("alice", { deck: starterChoice("annie") }));
    clock.advance(250);
    const bob = await matchmaker.enqueue(input("bob", { deck: starterChoice("garen") }));

    expect(bob.created).toBe(true);
    expect(bob.match).not.toBeNull();
    expect(bob.match!.p1).toEqual(alice.ticket);
    expect(bob.match!.p2).toEqual(bob.ticket);
    expect(bob.match!.p1.playerId).toBe("alice");
    expect(bob.match!.p2.playerId).toBe("bob");
    expect(bob.match!.matchedAt).toBe(5_250);
    expect(bob.match!.p1.deck.summary.name).toBe(STARTER_DECKS[0]!.name);
    expect(bob.match!.p2.deck.summary.name).toBe(STARTER_DECKS[1]!.name);
    expect(matchmaker.pendingCount).toBe(0);
    expect(matchmaker.tickets()).toEqual([]);
    expect(matchmaker.ticketFor("alice")).toBeNull();
    expect(matchmaker.ticketFor("bob")).toBeNull();
  });

  it("produces the same pair for the same inputs, clock and order", async () => {
    async function run(): Promise<MatchmakerEnqueueResult[]> {
      const clock = fakeClock(42);
      const matchmaker = new Matchmaker({ now: clock.now });
      const first = await matchmaker.enqueue(input("alice"));
      clock.advance(10);
      const second = await matchmaker.enqueue(input("bob", { deck: starterChoice("garen") }));
      return [first, second];
    }
    const left = await run();
    const right = await run();
    expect(left).toEqual(right);
    expect(left[1]!.match!.p1.playerId).toBe("alice");
    expect(left[1]!.match!.p2.playerId).toBe("bob");
  });

  it("matches FIFO when four players queue in sequence", async () => {
    const clock = fakeClock();
    const matchmaker = new Matchmaker({ now: clock.now });
    const a = await matchmaker.enqueue(input("a"));
    clock.advance(1);
    const b = await matchmaker.enqueue(input("b"));
    clock.advance(1);
    const c = await matchmaker.enqueue(input("c"));
    clock.advance(1);
    const d = await matchmaker.enqueue(input("d"));

    expect(a.match).toBeNull();
    expect(b.match!.p1.playerId).toBe("a");
    expect(b.match!.p2.playerId).toBe("b");
    expect(c.match).toBeNull();
    expect(d.match!.p1.playerId).toBe("c");
    expect(d.match!.p2.playerId).toBe("d");
    expect(matchmaker.pendingCount).toBe(0);
  });

  it("never pairs a player with themselves and does not duplicate their ticket", async () => {
    const clock = fakeClock(1_000);
    const matchmaker = new Matchmaker({ now: clock.now });
    const first = await matchmaker.enqueue(
      input("alice", { name: "Alice", deck: starterChoice("annie") }),
    );
    clock.advance(500);
    const duplicate = await matchmaker.enqueue(
      input("alice", { name: "Alice Two", deck: starterChoice("garen") }),
    );

    expect(duplicate.created).toBe(false);
    expect(duplicate.match).toBeNull();
    expect(duplicate.ticket).toEqual(first.ticket);
    expect(duplicate.ticket.name).toBe("Alice");
    expect(duplicate.ticket.deck.summary.name).toBe(STARTER_DECKS[0]!.name);
    expect(duplicate.ticket.enqueuedAt).toBe(first.ticket.enqueuedAt);
    expect(duplicate.ticket.expiresAt).toBe(first.ticket.expiresAt);
    expect(matchmaker.pendingCount).toBe(1);
    expect(matchmaker.tickets()).toEqual([first.ticket]);

    const bob = await matchmaker.enqueue(input("bob"));
    expect(bob.match).not.toBeNull();
    expect(bob.match!.p1.playerId).toBe("alice");
    expect(bob.match!.p2.playerId).toBe("bob");
    expect(bob.match!.p1.id).toBe(first.ticket.id);

    const again = await matchmaker.enqueue(input("alice"));
    expect(again.created).toBe(true);
    expect(again.ticket.id).not.toBe(first.ticket.id);
    expect(again.match).toBeNull();
    expect(matchmaker.pendingCount).toBe(1);
  });

  it("cancels a waiting ticket and only that ticket", async () => {
    const clock = fakeClock();
    const matchmaker = new Matchmaker({ now: clock.now });
    const alice = await matchmaker.enqueue(input("alice"));

    expect(matchmaker.cancel("bob")).toBeNull();
    expect(matchmaker.cancel("alice")).toEqual(alice.ticket);
    expect(matchmaker.cancel("alice")).toBeNull();
    expect(matchmaker.pendingCount).toBe(0);
    expect(matchmaker.ticketFor("alice")).toBeNull();

    const bob = await matchmaker.enqueue(input("bob"));
    expect(bob.match).toBeNull();
    const aliceAgain = await matchmaker.enqueue(input("alice"));
    expect(aliceAgain.match).not.toBeNull();
    expect(aliceAgain.match!.p1.playerId).toBe("bob");
    expect(aliceAgain.match!.p2.playerId).toBe("alice");
    expect(matchmaker.cancel("alice")).toBeNull();
  });

  it("expires waiting tickets after the injected TTL and returns them on expire", async () => {
    const clock = fakeClock(2_000);
    const matchmaker = new Matchmaker({ now: clock.now, ticketTtlMs: 1_000 });
    const alice = await matchmaker.enqueue(input("alice"));
    expect(alice.ticket.expiresAt).toBe(3_000);

    clock.advance(999);
    expect(matchmaker.expire()).toEqual([]);
    expect(matchmaker.ticketFor("alice")).toEqual(alice.ticket);
    expect(matchmaker.pendingCount).toBe(1);

    clock.advance(1);
    expect(matchmaker.expire()).toEqual([alice.ticket]);
    expect(matchmaker.expire()).toEqual([]);
    expect(matchmaker.ticketFor("alice")).toBeNull();
    expect(matchmaker.pendingCount).toBe(0);
    expect(matchmaker.cancel("alice")).toBeNull();
  });

  it("does not match a new player with an expired waiting ticket", async () => {
    const clock = fakeClock(0);
    const matchmaker = new Matchmaker({ now: clock.now, ticketTtlMs: 500 });
    const alice = await matchmaker.enqueue(input("alice"));
    clock.advance(501);

    const bob = await matchmaker.enqueue(input("bob"));
    expect(bob.created).toBe(true);
    expect(bob.match).toBeNull();
    expect(bob.expired).toEqual([alice.ticket]);
    expect(matchmaker.pendingCount).toBe(1);
    expect(matchmaker.ticketFor("alice")).toBeNull();
    expect(matchmaker.ticketFor("bob")).toEqual(bob.ticket);
  });

  it("cancelling an expired ticket returns null and removes it", async () => {
    const clock = fakeClock(0);
    const matchmaker = new Matchmaker({ now: clock.now, ticketTtlMs: 100 });
    await matchmaker.enqueue(input("alice"));
    clock.advance(100);

    expect(matchmaker.cancel("alice")).toBeNull();
    expect(matchmaker.pendingCount).toBe(0);
    expect(matchmaker.expire()).toEqual([]);
  });

  it("rejects an invalid deck through resolveDeckChoice without queueing a ticket", async () => {
    const clock = fakeClock();
    const matchmaker = new Matchmaker({ now: clock.now });

    await expect(
      matchmaker.enqueue(input("alice", { deck: { kind: "list", list: illegalList() } })),
    ).rejects.toMatchObject({ name: "DeckChoiceError", code: "invalid_deck" });
    expect(matchmaker.pendingCount).toBe(0);

    try {
      await matchmaker.enqueue(input("alice", { deck: { kind: "list", list: illegalList() } }));
      expect.unreachable("expected invalid_deck");
    } catch (error) {
      expect(error).toBeInstanceOf(DeckChoiceError);
      expect((error as DeckChoiceError).message).toMatch(/Main Deck/);
    }
    expect(matchmaker.pendingCount).toBe(0);

    const bob = await matchmaker.enqueue(input("bob"));
    expect(bob.match).toBeNull();
    expect(matchmaker.pendingCount).toBe(1);
  });

  it("forwards deck options so saved deck choices validate through decks.ts", async () => {
    const clock = fakeClock();
    const calls: Array<[string, string | undefined]> = [];
    const getSavedDeck: GetSavedDeck = (id, ownerId) => {
      calls.push([id, ownerId]);
      return { name: "Saved Garen", list: starterList(1) };
    };
    const matchmaker = new Matchmaker({
      now: clock.now,
      deckOptions: { getSavedDeck, ownerId: "user-1" },
    });

    const result = await matchmaker.enqueue(
      input("alice", { deck: { kind: "saved", id: "deck-1" } }),
    );
    expect(calls).toEqual([["deck-1", "user-1"]]);
    expect(result.ticket.deck.summary.name).toBe("Saved Garen");
    expect(result.ticket.deck.list).toEqual(starterList(1));
  });

  it("does not create a ticket when an existing player sends an invalid deck", async () => {
    const clock = fakeClock();
    const matchmaker = new Matchmaker({ now: clock.now });
    const alice = await matchmaker.enqueue(input("alice"));
    await expect(
      matchmaker.enqueue(input("alice", { deck: { kind: "saved", id: "missing" } })),
    ).rejects.toMatchObject({ code: "invalid_deck" });
    expect(matchmaker.tickets()).toEqual([alice.ticket]);
  });

  it("uses an injected ticket id generator", async () => {
    const clock = fakeClock();
    let next = 0;
    const matchmaker = new Matchmaker({
      now: clock.now,
      newTicketId: () => `ticket-${++next}`,
    });
    const first = await matchmaker.enqueue(input("alice"));
    const second = await matchmaker.enqueue(input("bob"));
    expect(first.ticket.id).toBe("ticket-1");
    expect(second.ticket.id).toBe("ticket-2");
    expect(second.match!.p1.id).toBe("ticket-1");
    expect(second.match!.p2.id).toBe("ticket-2");
  });
});
