import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { InviteListItem } from "@/lib/auth/invites";

vi.mock("@/components/shell/SignOutButton", () => ({
  SignOutButton: ({ testId }: { testId?: string }) => (
    <button type="button" data-testid={testId}>
      Sign out
    </button>
  ),
}));

const { AccountScreen } = await import("@/app/login/account-screen");

const invites: readonly InviteListItem[] = [
  {
    id: "11111111-1111-4111-8111-111111111111",
    label: "Waiting Friend",
    status: "waiting",
    expiresAt: "2026-12-29T12:00:00.000Z",
    createdAt: "2026-12-22T12:00:00.000Z",
  },
  {
    id: "22222222-2222-4222-8222-222222222222",
    label: "Joined Friend",
    status: "joined",
    expiresAt: "2026-12-29T12:00:00.000Z",
    createdAt: "2026-12-22T12:00:00.000Z",
  },
  {
    id: "33333333-3333-4333-8333-333333333333",
    label: "Expired Friend",
    status: "expired",
    expiresAt: "2026-12-20T12:00:00.000Z",
    createdAt: "2026-12-13T12:00:00.000Z",
  },
  {
    id: "44444444-4444-4444-8444-444444444444",
    label: "Canceled Friend",
    status: "canceled",
    expiresAt: "2026-12-29T12:00:00.000Z",
    createdAt: "2026-12-22T12:00:00.000Z",
  },
];

describe("AccountScreen invite section (#1320)", () => {
  it("is hidden from non-admin accounts even with invites configured", () => {
    const html = renderToStaticMarkup(
      <AccountScreen
        email="player@riftbound.gg"
        displayName="Player"
        premium={false}
        admin={false}
        invitesConfigured
        initialInvites={invites}
      />,
    );
    expect(html).toContain('data-testid="account-screen"');
    expect(html).not.toContain('data-testid="invite-section"');
    expect(html).not.toContain("Invite a friend");
    expect(html).not.toContain("Waiting Friend");
  });

  it("shows the not-set-up message without a form when the key is missing", () => {
    const html = renderToStaticMarkup(
      <AccountScreen
        email="admin@riftbound.gg"
        displayName="Admin"
        premium={false}
        admin
        invitesConfigured={false}
        initialInvites={[]}
      />,
    );
    expect(html).toContain('data-testid="invite-section"');
    expect(html).toContain('data-testid="invite-not-configured"');
    expect(html).toContain("Invites aren&#x27;t set up yet.");
    expect(html).not.toContain('data-testid="invite-form"');
    expect(html).not.toContain('data-testid="invite-create"');
    expect(html).not.toContain('data-testid="invite-list"');
  });

  it("shows the empty state, form and all four statuses with Cancel only on Waiting", () => {
    const empty = renderToStaticMarkup(
      <AccountScreen
        email="admin@riftbound.gg"
        displayName="Admin"
        premium={false}
        admin
        invitesConfigured
        initialInvites={[]}
      />,
    );
    expect(empty).toContain('data-testid="invite-empty"');
    expect(empty).toContain("No invites yet.");
    expect(empty).toContain('data-testid="invite-create"');
    expect(empty).toContain("Create invite link");
    expect(empty).toContain("For whom?");

    const html = renderToStaticMarkup(
      <AccountScreen
        email="admin@riftbound.gg"
        displayName="Admin"
        premium={false}
        admin
        invitesConfigured
        initialInvites={invites}
      />,
    );
    for (const [label, status] of [
      ["Waiting Friend", "Waiting"],
      ["Joined Friend", "Joined"],
      ["Expired Friend", "Expired"],
      ["Canceled Friend", "Canceled"],
    ] as const) {
      expect(html).toContain(label);
      expect(html).toContain(`>${status}<`);
    }
    expect(html.match(/data-testid="invite-cancel"/g)).toHaveLength(1);
    expect(html.match(/Expires Dec 29, 2026/g)).toHaveLength(1);
    expect(html.match(/Expired Dec 20, 2026/g)).toHaveLength(1);
    expect(html).not.toContain("Expires Dec 20, 2026");
    expect(html.match(/data-testid="invite-expiry"/g)).toHaveLength(2);
    expect(html).not.toContain('data-testid="invite-created"');
    expect(html).not.toContain("Copy link");
  });

  it("keeps the rest of the account actions alongside the invite section", () => {
    const html = renderToStaticMarkup(
      <AccountScreen
        email="admin@riftbound.gg"
        displayName="Admin"
        premium={false}
        admin
        invitesConfigured
        initialInvites={[]}
      />,
    );
    for (const id of ["account-sign-out", "account-continue", "account-you"]) {
      expect(html).toContain(`data-testid="${id}"`);
    }
  });
});
