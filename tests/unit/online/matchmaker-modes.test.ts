import { describe, expect, it } from "vitest";
import { BASE_RATING, type DeckChoice } from "@/lib/sim/online";
import {
  DEFAULT_TICKET_TTL_MS,
  Matchmaker,
  MatchmakerError,
  RANKED_BASE_WINDOW,
  RANKED_WINDOW_GROWTH_PER_SECOND,
  rankedTolerance,
  type MatchmakerEnqueueInput,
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

const DECK: DeckChoice = { kind: "starter", id: "annie" };

function input(
  playerId: string,
  overrides: Partial<MatchmakerEnqueueInput> = {},
): MatchmakerEnqueueInput {
  return { playerId, name: playerId, deck: DECK, ...overrides };
}

function ranked(
  playerId: string,
  accountId: string,
  rating = BASE_RATING,
  overrides: Partial<MatchmakerEnqueueInput> = {},
): MatchmakerEnqueueInput {
  return input(playerId, { accountId, mode: "ranked", rating, ...overrides });
}

describe("Matchmaker modes (#1008)", () => {
  it("defaults to casual and keeps the FIFO pair unchanged", async () => {
    const clock = fakeClock();
    const matchmaker = new Matchmaker({ now: clock.now });
    const alice = await matchmaker.enqueue(input("alice"));
    expect(alice.ticket.mode).toBe("casual");
    expect(alice.ticket.rating).toBeUndefined();
    const bob = await matchmaker.enqueue(input("bob"));
    expect(bob.match?.mode).toBe("casual");
    expect(bob.match?.p1.playerId).toBe("alice");
    expect(bob.match?.p2.playerId).toBe("bob");
    expect(matchmaker.pendingCount).toBe(0);
  });

  it("requires a verified account for ranked (account_required) without queueing", async () => {
    const clock = fakeClock();
    const matchmaker = new Matchmaker({ now: clock.now });
    await expect(matchmaker.enqueue(input("guest", { mode: "ranked" }))).rejects.toMatchObject({
      name: "MatchmakerError",
      code: "account_required",
      message: "Sign in to play Ranked",
    });
    expect(matchmaker.pendingCount).toBe(0);
    // Blank account ids are rejected too.
    await expect(
      matchmaker.enqueue(input("guest", { mode: "ranked", accountId: "   " })),
    ).rejects.toBeInstanceOf(MatchmakerError);
    // Guests stay welcome in casual.
    const guest = await matchmaker.enqueue(input("guest", { mode: "casual" }));
    expect(guest.created).toBe(true);
    expect(guest.ticket.accountId).toBeUndefined();
  });

  it("never pairs tickets from different modes", async () => {
    const clock = fakeClock();
    const matchmaker = new Matchmaker({ now: clock.now });
    await matchmaker.enqueue(input("casual-player"));
    const rankedPlayer = await matchmaker.enqueue(ranked("ranked-player", "acct-ranked", 1200));
    expect(rankedPlayer.match).toBeNull();
    expect(matchmaker.pendingCount).toBe(2);
    expect(matchmaker.tickets().map((ticket) => ticket.mode)).toEqual(["casual", "ranked"]);
  });

  it("never pairs the same account with itself and allows only one ticket per account", async () => {
    const clock = fakeClock();
    const matchmaker = new Matchmaker({ now: clock.now });
    await matchmaker.enqueue(ranked("conn-1", "acct-same", 1200));
    await expect(matchmaker.enqueue(ranked("conn-2", "acct-same", 1200))).rejects.toMatchObject({
      code: "not_allowed",
      message: "This account is already in the queue",
    });
    expect(matchmaker.pendingCount).toBe(1);
    // Cancelling frees the account for a new connection.
    matchmaker.cancel("conn-1");
    const rejoined = await matchmaker.enqueue(ranked("conn-2", "acct-same", 1200));
    expect(rejoined.created).toBe(true);
    expect(rejoined.match).toBeNull();
  });

  it("refuses switching modes on the same connection while waiting", async () => {
    const clock = fakeClock();
    const matchmaker = new Matchmaker({ now: clock.now });
    await matchmaker.enqueue(input("alice"));
    await expect(matchmaker.enqueue(ranked("alice", "acct-alice", 1200))).rejects.toMatchObject({
      code: "not_allowed",
      message: "Leave the current queue before joining another mode",
    });
  });

  it("pairs ranked players inside the base window with the older ticket as p1", async () => {
    const clock = fakeClock(5_000);
    const matchmaker = new Matchmaker({ now: clock.now });
    const alice = await matchmaker.enqueue(ranked("alice", "acct-a", 1200));
    clock.advance(250);
    const bob = await matchmaker.enqueue(ranked("bob", "acct-b", 1300));
    expect(bob.match).not.toBeNull();
    expect(bob.match?.mode).toBe("ranked");
    expect(bob.match?.p1).toEqual(alice.ticket);
    expect(bob.match?.p2.playerId).toBe("bob");
    expect(bob.match?.matchedAt).toBe(5_250);
    expect(matchmaker.pendingCount).toBe(0);
  });

  it("does not pair outside the window until tolerance grows with wait time", async () => {
    const clock = fakeClock(0);
    const matchmaker = new Matchmaker({ now: clock.now, ticketTtlMs: 120_000 });
    const alice = await matchmaker.enqueue(ranked("alice", "acct-a", 1200));
    const bob = await matchmaker.enqueue(ranked("bob", "acct-b", 1301));
    expect(bob.match).toBeNull();
    expect(matchmaker.pendingCount).toBe(2);
    // diff 101 = base 100 + 25/s -> 1 second.
    expect(matchmaker.nextPairAt()).toBe(1_000);

    clock.advance(999);
    expect(rankedTolerance(0, 999)).toBe(RANKED_BASE_WINDOW);
    expect(matchmaker.takeMatch()).toBeNull();

    clock.advance(1);
    expect(rankedTolerance(0, 1_000)).toBe(RANKED_BASE_WINDOW + RANKED_WINDOW_GROWTH_PER_SECOND);
    const match = matchmaker.takeMatch();
    expect(match?.p1).toEqual(alice.ticket);
    expect(match?.p2).toEqual(bob.ticket);
    expect(match?.mode).toBe("ranked");
    expect(matchmaker.pendingCount).toBe(0);
  });

  it("keeps waiting forever until the window opens (no starvation)", async () => {
    const clock = fakeClock(0);
    const matchmaker = new Matchmaker({ now: clock.now, ticketTtlMs: DEFAULT_TICKET_TTL_MS });
    await matchmaker.enqueue(ranked("alice", "acct-a", 1200));
    const bob = await matchmaker.enqueue(ranked("bob", "acct-b", 2000));
    expect(bob.match).toBeNull();
    // diff 800 -> base 100 + 25/s * 28 s.
    const waitMs = 28_000;
    expect(matchmaker.nextPairAt()).toBe(waitMs);
    clock.advance(waitMs - 1);
    expect(matchmaker.takeMatch()).toBeNull();
    clock.advance(1);
    expect(matchmaker.takeMatch()?.mode).toBe("ranked");
  });

  it("gives up the pair timer when the tickets would expire before the window opens", async () => {
    const clock = fakeClock(0);
    const matchmaker = new Matchmaker({ now: clock.now, ticketTtlMs: 1_000 });
    await matchmaker.enqueue(ranked("alice", "acct-a", 1200));
    const bob = await matchmaker.enqueue(ranked("bob", "acct-b", 1400));
    expect(bob.match).toBeNull();
    expect(matchmaker.nextPairAt()).toBeNull();
  });

  it("chooses the eligible ranked pair with the smallest rating difference", async () => {
    const clock = fakeClock(0);
    const matchmaker = new Matchmaker({ now: clock.now, ticketTtlMs: 120_000 });
    const alice = await matchmaker.enqueue(ranked("alice", "acct-a", 1200));
    const bob = await matchmaker.enqueue(ranked("bob", "acct-b", 1500));
    const carol = await matchmaker.enqueue(ranked("carol", "acct-c", 1610));
    expect(alice.match).toBeNull();
    expect(bob.match).toBeNull();
    expect(carol.match).toBeNull();
    clock.advance(8_000);
    const match = matchmaker.takeMatch();
    // bob-carol = 110 is the closest eligible pair once windows expand.
    expect(match?.p1.playerId).toBe("bob");
    expect(match?.p2.playerId).toBe("carol");
    expect(matchmaker.ticketFor("alice")).not.toBeNull();
  });

  it("reports 1-based positions per mode and ignores other modes", async () => {
    const clock = fakeClock();
    const matchmaker = new Matchmaker({ now: clock.now });
    await matchmaker.enqueue(input("casual-a"));
    await matchmaker.enqueue(ranked("ranked-a", "acct-a", 1200));
    await matchmaker.enqueue(ranked("ranked-b", "acct-b", 1600));
    expect(matchmaker.positionFor("casual-a")).toBe(1);
    expect(matchmaker.positionFor("ranked-a")).toBe(1);
    expect(matchmaker.positionFor("ranked-b")).toBe(2);
    expect(matchmaker.positionFor("missing")).toBeNull();
    matchmaker.cancel("ranked-a");
    expect(matchmaker.positionFor("ranked-b")).toBe(1);
  });

  it("is deterministic for identical inputs, clock and order", async () => {
    async function run() {
      const clock = fakeClock(42);
      const matchmaker = new Matchmaker({ now: clock.now, ticketTtlMs: 120_000 });
      await matchmaker.enqueue(ranked("a", "acct-a", 1200));
      await matchmaker.enqueue(ranked("b", "acct-b", 1400));
      await matchmaker.enqueue(ranked("c", "acct-c", 1550));
      clock.advance(2_000);
      return matchmaker.takeMatch();
    }
    const left = await run();
    const right = await run();
    expect(left).toEqual(right);
    expect(left?.p2.playerId).toBe("c");
  });
});
