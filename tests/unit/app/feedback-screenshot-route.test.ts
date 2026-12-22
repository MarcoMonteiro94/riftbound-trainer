import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSessionUser: vi.fn(),
  storeFeedbackScreenshot: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/server", () => ({ getSessionUser: mocks.getSessionUser }));
vi.mock("@/lib/feedback-storage", () => ({
  storeFeedbackScreenshot: mocks.storeFeedbackScreenshot,
}));

const { POST } = await import("@/app/api/feedback/screenshot/route");

const USER = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "player@riftbound.gg",
  displayName: "Player One",
  createdAt: "2026-01-01T00:00:00.000Z",
};

const PNG_BYTES = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function screenshotRequest(file: File | string | null, field = "file"): Request {
  const form = new FormData();
  if (file !== null) form.append(field, file);
  return new Request("http://localhost/api/feedback/screenshot", { method: "POST", body: form });
}

function pngFile(name = "shot.png", size = PNG_BYTES.length): File {
  return new File([PNG_BYTES.slice(0, Math.min(size, PNG_BYTES.length))], name, {
    type: "image/png",
  });
}

beforeEach(() => {
  Object.values(mocks).forEach((fn) => fn.mockReset());
  mocks.getSessionUser.mockResolvedValue(USER);
  mocks.storeFeedbackScreenshot.mockResolvedValue({
    ok: true,
    url: "https://example.test/storage/v1/object/public/feedback-screenshots/u/shot.png",
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("POST /api/feedback/screenshot (#1232)", () => {
  it("returns 401 for guests and never uploads", async () => {
    mocks.getSessionUser.mockResolvedValue(null);
    const response = await POST(screenshotRequest(pngFile()));
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      error: "unauthorized",
      message: "Sign in to continue.",
    });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(mocks.storeFeedbackScreenshot).not.toHaveBeenCalled();
  });

  it("rejects a missing file with an English message", async () => {
    const response = await POST(screenshotRequest(null));
    expect(response.status).toBe(400);
    expect((await response.json()).message).toBe("Attach an image file (PNG, JPG, WebP or GIF).");
    expect(mocks.storeFeedbackScreenshot).not.toHaveBeenCalled();
  });

  it("rejects non-image, empty and unsupported files before uploading", async () => {
    for (const [file, expected] of [
      [new File(["notes"], "notes.txt", { type: "text/plain" }), "image file"],
      [new File([], "empty.png", { type: "image/png" }), "empty"],
      [new File(["<svg></svg>"], "vector.svg", { type: "image/svg+xml" }), "image file"],
    ] as const) {
      const response = await POST(screenshotRequest(file));
      expect(response.status).toBe(400);
      expect((await response.json()).message).toContain(expected);
    }
    expect(mocks.storeFeedbackScreenshot).not.toHaveBeenCalled();
  });

  it("rejects files over 5 MB", async () => {
    const file = new File([new Uint8Array(5 * 1024 * 1024 + 1)], "huge.png", {
      type: "image/png",
    });
    const response = await POST(screenshotRequest(file));
    expect(response.status).toBe(400);
    expect((await response.json()).message).toContain("5 MB");
    expect(mocks.storeFeedbackScreenshot).not.toHaveBeenCalled();
  });

  it("returns 400 when the body is not multipart form data", async () => {
    const response = await POST(
      new Request("http://localhost/api/feedback/screenshot", { method: "POST", body: "nope" }),
    );
    expect(response.status).toBe(400);
    expect((await response.json()).message).toContain("image file");
  });

  it("uploads as the session user and returns the public URL", async () => {
    const file = pngFile();
    const response = await POST(screenshotRequest(file));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      url: "https://example.test/storage/v1/object/public/feedback-screenshots/u/shot.png",
    });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(mocks.storeFeedbackScreenshot).toHaveBeenCalledTimes(1);
    const call = mocks.storeFeedbackScreenshot.mock.calls[0]![0];
    expect(call.userId).toBe(USER.id);
    expect(call.file).toMatchObject({
      name: "shot.png",
      size: PNG_BYTES.length,
      type: "image/png",
    });
    expect(Array.from(call.data as Uint8Array)).toEqual(Array.from(PNG_BYTES));
  });

  it("maps storage errors without leaking details", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.storeFeedbackScreenshot.mockResolvedValue({
      ok: false,
      code: "not_configured",
      message: "Screenshot upload isn't configured.",
    });
    const unconfigured = await POST(screenshotRequest(pngFile()));
    expect(unconfigured.status).toBe(503);
    expect((await unconfigured.json()).message).toBe("Screenshot upload isn't configured.");

    mocks.storeFeedbackScreenshot.mockResolvedValue({
      ok: false,
      code: "upload_failed",
      message: "Couldn't upload the screenshot. Try again.",
    });
    const failed = await POST(screenshotRequest(pngFile()));
    expect(failed.status).toBe(502);
    expect(await failed.json()).toEqual({
      error: "upload_failed",
      message: "Couldn't upload the screenshot. Try again.",
    });
  });
});
