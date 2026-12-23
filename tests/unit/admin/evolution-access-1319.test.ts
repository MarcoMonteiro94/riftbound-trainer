/**
 * #1319: a API do painel de evolução é só do admin, responde 503 (nunca 500)
 * quando o banco falha, e a tela que vai no JavaScript público não nomeia o que
 * mede.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ user: null as { email: string } | null, db: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/server", () => ({ getSessionUser: async () => session.user }));
vi.mock("@/lib/db", () => ({ getDb: session.db }));

import { GET } from "@/app/api/admin/personas/evolution/route";
import { independentDifference, signed, toneOf } from "@/app/admin/personas/evolution-view";

const request = () => new Request("http://localhost/api/admin/personas/evolution");

beforeEach(() => {
  session.user = null;
  session.db.mockReset();
  vi.stubEnv("ADMIN_EMAILS", "boss@riftbound.gg");
});

describe("evolution API access (#1319)", () => {
  it("answers 401 to a visitor and an empty 404 to a regular account, without reading", async () => {
    expect((await GET(request())).status).toBe(401);
    session.user = { email: "player@riftbound.gg" };
    const player = await GET(request());
    expect(player.status).toBe(404);
    expect(await player.text()).toBe("");
    expect(session.db).not.toHaveBeenCalled();
  });

  it("turns a database failure into 503, never 500", async () => {
    session.user = { email: "boss@riftbound.gg" };
    session.db.mockImplementation(() => {
      throw new Error("connection refused");
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const answer = await GET(request());
    expect(answer.status).toBe(503);
    expect(await answer.json()).toEqual({ error: "unavailable" });
  });

  it("keeps the marker out of the files that ship to all players", () => {
    for (const file of [
      "src/app/admin/personas/evolution-screen.tsx",
      "src/app/admin/personas/evolution-charts.tsx",
    ]) {
      const code = readFileSync(path.resolve(process.cwd(), file), "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/^\s*\/\/.*$/gm, "");
      expect(code, file).not.toMatch(/persona/i);
    }
  });
});

describe("margin rules (#1319)", () => {
  it("only calls a direction when the whole margin is on one side of zero", () => {
    expect(toneOf(0.1, 4)).toBe("up");
    expect(toneOf(-4, -0.1)).toBe("down");
    expect(toneOf(0, 4)).toBe("flat");
    expect(toneOf(-4, 0)).toBe("flat");
    expect(signed(0.04)).toBe("+0.04");
    expect(signed(-12.5)).toBe("−13");
  });

  it("gives independent samples a margin that contains zero when nothing changed", () => {
    const same = independentDifference({ wins: 32, games: 64 }, { wins: 32, games: 64 });
    expect(same.value).toBe(0);
    expect(same.low).toBeLessThan(0);
    expect(same.high).toBeGreaterThan(0);
  });
});
