/**
 * #1362: a lista entrega quem é persona, então para quem não é admin a página, a
 * API, o item de menu e o JavaScript público não existem nem a nomeiam.
 */
// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import path from "node:path";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ user: null as { email: string } | null, db: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/play",
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }),
}));
vi.mock("@/app/login/actions", () => ({ signOutAction: vi.fn() }));
vi.mock("@/lib/auth/server", () => ({ getSessionUser: async () => session.user }));
vi.mock("@/lib/db", () => ({ getDb: session.db }));

import { SiteShell } from "@/components/shell/SiteShell";
import { adminLinksFor } from "@/lib/admin-links";
import { isAdminOnlyPath } from "@/lib/auth/routes";
import { GET } from "@/app/api/admin/personas/route";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeEach(() => {
  session.user = null;
  session.db.mockReset();
  vi.stubEnv("ADMIN_EMAILS", "boss@riftbound.gg");
});

function shellHtml(email: string): string {
  const container = document.createElement("div");
  const root = createRoot(container);
  const viewer = { email, displayName: "Player", premium: false, adminLinks: adminLinksFor(email) };
  act(() => root.render(<SiteShell viewer={viewer}>content</SiteShell>));
  const html = container.innerHTML;
  act(() => root.unmount());
  return html;
}

describe("admin live matches access (#1362)", () => {
  it("guards /admin and /api/admin, not look-alikes", () => {
    for (const path_ of ["/admin", "/admin/personas", "/api/admin/personas"]) {
      expect(isAdminOnlyPath(path_), path_).toBe(true);
    }
    for (const path_ of ["/administrator", "/online/watch/AB", "/api/leaderboard"]) {
      expect(isAdminOnlyPath(path_), path_).toBe(false);
    }
  });

  it("answers a visitor like any API and a regular account with an empty 404, without reading", async () => {
    const guest = await GET();
    expect(guest.status).toBe(401);
    expect(await guest.text()).not.toMatch(/persona/i);

    session.user = { email: "player@riftbound.gg" };
    const player = await GET();
    expect(player.status).toBe(404);
    expect(await player.text()).toBe("");
    expect(session.db).not.toHaveBeenCalled();
  });

  it("puts the menu item in the shell for the admin only, on desktop and phone", () => {
    const admin = shellHtml("boss@riftbound.gg");
    expect(admin).toContain('data-testid="shell-admin-link"');
    expect(admin).toContain('data-testid="shell-admin-link-mobile"');
    const player = shellHtml("player@riftbound.gg");
    expect(player).not.toMatch(/persona|\/admin|shell-admin-link/i);
  });

  it("keeps the marker out of every file that ships to all players", () => {
    for (const file of [
      "src/app/admin/personas/live-matches-screen.tsx",
      "src/app/admin/personas/live-matches-text.ts",
      "src/lib/live-matches.ts",
      "src/components/shell/SiteShell.tsx",
      "src/app/login/account-screen.tsx",
      "src/app/online/online-watch.tsx",
      "src/app/online/spectator-table.tsx",
    ]) {
      const code = readFileSync(path.resolve(process.cwd(), file), "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/^\s*\/\/.*$/gm, "");
      expect(code, file).not.toMatch(/persona/i);
    }
  });
});
