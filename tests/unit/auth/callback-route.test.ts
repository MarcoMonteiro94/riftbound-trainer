import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  exchangeCodeForSession: vi.fn(),
  revalidatePath: vi.fn(),
  configured: true,
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("@/lib/auth/config", () => ({
  readSupabasePublicConfig: () =>
    mocks.configured ? { url: "http://auth.local", anonKey: "anon" } : null,
}));
vi.mock("@/lib/auth/server", () => ({
  createServerSupabase: async () => ({
    auth: { exchangeCodeForSession: mocks.exchangeCodeForSession },
  }),
}));

const { GET } = await import("@/app/auth/callback/route");

function request(path: string) {
  return new NextRequest(`http://localhost:3100${path}`);
}

beforeEach(() => {
  mocks.exchangeCodeForSession.mockReset();
  mocks.revalidatePath.mockReset();
  mocks.configured = true;
});

describe("GET /auth/callback", () => {
  it("exchanges the code with the flow id, revalidates and redirects to the safe next path", async () => {
    mocks.exchangeCodeForSession.mockResolvedValue({
      data: { session: { access_token: "t" }, user: { id: "u1" } },
      error: null,
    });
    const response = await GET(
      request("/auth/callback?code=auth-code&next=%2Fdecks%3Ftab%3Dmine&sb_flow_id=flow-12345678"),
    );
    expect(mocks.exchangeCodeForSession).toHaveBeenCalledWith("auth-code", {
      flowId: "flow-12345678",
    });
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/", "layout");
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("http://localhost:3100/decks?tab=mine");
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("works without sb_flow_id and ignores an external next", async () => {
    mocks.exchangeCodeForSession.mockResolvedValue({
      data: { session: { access_token: "t" }, user: { id: "u1" } },
      error: null,
    });
    const response = await GET(
      request("/auth/callback?code=auth-code&next=https%3A%2F%2Fevil.example%2Fphish"),
    );
    expect(mocks.exchangeCodeForSession).toHaveBeenCalledWith("auth-code", undefined);
    expect(response.headers.get("location")).toBe("http://localhost:3100/");
  });

  it("redirects missing codes, provider errors and bad flow ids to the login error state", async () => {
    const missing = await GET(request("/auth/callback?next=%2Fonline"));
    expect(missing.headers.get("location")).toBe(
      "http://localhost:3100/login?authError=missing_code&next=%2Fonline",
    );
    expect(mocks.exchangeCodeForSession).not.toHaveBeenCalled();

    const disabled = await GET(
      request(
        "/auth/callback?error=server_error&error_code=validation_failed&error_description=Unsupported+provider%3A+provider+is+not+enabled",
      ),
    );
    expect(disabled.headers.get("location")).toBe(
      "http://localhost:3100/login?authError=provider_disabled",
    );
    expect(disabled.headers.get("location")).not.toContain("Unsupported");

    const badFlow = await GET(
      request("/auth/callback?code=auth-code&sb_flow_id=not%20a%20valid%20flow"),
    );
    expect(badFlow.headers.get("location")).toBe("http://localhost:3100/login?authError=failed");
    expect(mocks.exchangeCodeForSession).not.toHaveBeenCalled();
  });

  it("maps exchange errors without leaking provider details and fails closed when unconfigured", async () => {
    mocks.exchangeCodeForSession.mockResolvedValue({
      data: { session: null, user: null },
      error: { code: "flow_state_code_verifier_mismatch", message: "verifier mismatch secret-ish" },
    });
    const expired = await GET(request("/auth/callback?code=auth-code&next=%2Fdecks"));
    expect(expired.headers.get("location")).toBe(
      "http://localhost:3100/login?authError=expired&next=%2Fdecks",
    );
    expect(mocks.revalidatePath).not.toHaveBeenCalled();

    mocks.configured = false;
    const unconfigured = await GET(request("/auth/callback?code=auth-code"));
    expect(unconfigured.headers.get("location")).toBe(
      "http://localhost:3100/login?authError=accounts_unavailable",
    );
    expect(mocks.exchangeCodeForSession).toHaveBeenCalledTimes(1);
  });
});
