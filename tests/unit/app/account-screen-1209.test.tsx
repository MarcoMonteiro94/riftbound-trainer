import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { COSMETICS_ENABLED } from "@/lib/cosmetics";

vi.mock("@/components/shell/SignOutButton", () => ({
  SignOutButton: () => <button type="button">Sign out</button>,
}));

const { AccountScreen } = await import("@/app/login/account-screen");

describe("AccountScreen beta access (#1209)", () => {
  it("shows the stats link for beta accounts by default", () => {
    const html = renderToStaticMarkup(
      <AccountScreen email="old@riftbound.gg" displayName="Old" premium={false} />,
    );
    expect(html).toContain('data-testid="account-you"');
    expect(html).toContain("Stats &amp; match history");
  });

  it("hides the stats link for non-beta accounts while keeping the rest of the account screen", () => {
    const html = renderToStaticMarkup(
      <AccountScreen
        email="new@riftbound.gg"
        displayName="New"
        premium={false}
        showStatsLink={false}
      />,
    );
    expect(html).not.toContain('data-testid="account-you"');
    expect(html).toContain('data-testid="account-continue"');
    expect(html).toContain('data-testid="account-screen"');
    if (COSMETICS_ENABLED) {
      expect(html).toContain('data-testid="account-cosmetics"');
    } else {
      expect(html).not.toContain('data-testid="account-cosmetics"');
      expect(html).not.toMatch(/cosmetic/i);
    }
  });
});
