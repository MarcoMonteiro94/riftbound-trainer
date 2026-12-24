/**
 * #1471: a rota do replay para quem não jogou. O repositório é o de verdade,
 * sobre um banco de mentira que devolve linhas com as contas dos dois assentos.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { MatchReplay } from "@/lib/sim/replay/format";
import { recordedMatch } from "../replay/support/matches";

const ACCOUNT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ACCOUNT_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const MATCH_ID = "10000000-0000-4000-8000-000000000001";
const STRANGER = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "stranger@riftbound.gg",
  displayName: "Stranger",
  createdAt: "2026-01-01T00:00:00.000Z",
};

let replay: MatchReplay;
let rows: unknown[][] = [];
const fakeDb = {
  select: () => {
    const result = Promise.resolve(rows.shift() ?? []);
    const chain = {
      from: () => chain,
      innerJoin: () => chain,
      leftJoin: () => chain,
      where: () => result,
    };
    return chain;
  },
};

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
const getSessionUser = vi.fn();
vi.mock("@/lib/auth/server", () => ({ getSessionUser: () => getSessionUser() }));
vi.mock("@/lib/db", () => ({ getDb: () => fakeDb }));

const { GET } = await import("@/app/api/me/matches/[id]/replay/route");

const get = (query = "") =>
  GET(new Request(`http://localhost/api/me/matches/${MATCH_ID}/replay${query}`), {
    params: Promise.resolve({ id: MATCH_ID }),
  });

function seed(p1: string | null = ACCOUNT_A, p2: string | null = ACCOUNT_B) {
  const { v, ...columns } = replay;
  rows = [
    [
      {
        replay: {
          ...columns,
          matchId: MATCH_ID,
          formatVersion: v,
          createdAt: new Date(),
        },
        p1AccountId: p1,
        p2AccountId: p2,
      },
    ],
    [],
    [],
  ];
}

beforeAll(async () => {
  ({ replay } = await recordedMatch(1, "heuristic"));
}, 30_000);

beforeEach(() => {
  getSessionUser.mockReset().mockResolvedValue(STRANGER);
});

describe("GET /api/me/matches/[id]/replay, shared link (#1471)", () => {
  it("answers 401 without a session", async () => {
    getSessionUser.mockResolvedValue(null);
    seed();
    expect((await get("?from=p2")).status).toBe(401);
  });

  it("seats a reader who did not play at ?from and ignores an invalid value", async () => {
    for (const [query, seat] of [
      ["?from=p2", "p2"],
      ["?from=p1", "p1"],
      ["?from=p3", "p1"],
      ["", "p1"],
    ] as const) {
      seed();
      expect(await (await get(query)).json()).toMatchObject({
        viewerSeat: seat,
        spectator: true,
      });
    }
  });

  it("sends no account, e-mail or persona field to a reader who did not play", async () => {
    seed();
    const body = (await (await get()).json()) as { replay: object };
    expect(Object.keys(body).sort()).toEqual(["matchId", "replay", "spectator", "viewerSeat"]);
    expect(Object.keys(body.replay).sort()).toEqual(Object.keys(replay).sort());
    const json = JSON.stringify(body);
    for (const secret of [ACCOUNT_A, ACCOUNT_B, STRANGER.id, STRANGER.email]) {
      expect(json).not.toContain(secret);
    }
    expect(json).not.toMatch(/persona|account|email/i);
  });

  it("hides a match between personas from a reader who is not admin", async () => {
    seed(null, null);
    expect((await get()).status).toBe(404);
  });
});
