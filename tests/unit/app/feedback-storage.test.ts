import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  readSupabasePublicConfig: vi.fn(),
  createServerSupabase: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/config", () => ({
  readSupabasePublicConfig: mocks.readSupabasePublicConfig,
}));
vi.mock("@/lib/auth/server", () => ({
  createServerSupabase: mocks.createServerSupabase,
}));

const { storeFeedbackScreenshot } = await import("@/lib/feedback-storage");

const USER_ID = "11111111-1111-4111-8111-111111111111";
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function fakeSupabase(result: {
  uploadError?: { name?: string; message?: string } | null;
  publicUrl?: string | null;
}) {
  const upload = vi.fn().mockResolvedValue({ data: null, error: result.uploadError ?? null });
  const getPublicUrl = vi.fn().mockReturnValue({
    data: { publicUrl: result.publicUrl ?? "" },
  });
  const from = vi.fn().mockReturnValue({ upload, getPublicUrl });
  return { client: { storage: { from } }, from, upload, getPublicUrl };
}

beforeEach(() => {
  Object.values(mocks).forEach((fn) => fn.mockReset());
  mocks.readSupabasePublicConfig.mockReturnValue({
    url: "https://project.supabase.co",
    anonKey: "anon-key",
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("storeFeedbackScreenshot (#1232)", () => {
  it("validates type and size before touching Supabase", async () => {
    const invalid = await storeFeedbackScreenshot({
      userId: USER_ID,
      file: { name: "notes.txt", size: 8, type: "text/plain" },
      data: PNG,
      now: 123,
    });
    expect(invalid).toEqual({
      ok: false,
      code: "invalid",
      message: "Attach an image file (PNG, JPG, WebP or GIF).",
    });
    const huge = await storeFeedbackScreenshot({
      userId: USER_ID,
      file: { name: "huge.png", size: 5 * 1024 * 1024 + 1, type: "image/png" },
      data: PNG,
      now: 123,
    });
    expect(huge.ok).toBe(false);
    expect(!huge.ok && huge.code).toBe("invalid");
    expect(mocks.createServerSupabase).not.toHaveBeenCalled();
  });

  it("reports missing Supabase config as not configured", async () => {
    mocks.readSupabasePublicConfig.mockReturnValue(null);
    expect(
      await storeFeedbackScreenshot({
        userId: USER_ID,
        file: { name: "shot.png", size: PNG.length, type: "image/png" },
        data: PNG,
        now: 123,
      }),
    ).toEqual({
      ok: false,
      code: "not_configured",
      message: "Screenshot upload isn't configured.",
    });
  });

  it("uploads to the user's folder with a MIME-derived extension and returns the public URL", async () => {
    const fake = fakeSupabase({
      publicUrl:
        "https://project.supabase.co/storage/v1/object/public/feedback-screenshots/u/123.jpg",
    });
    mocks.createServerSupabase.mockResolvedValue(fake.client);
    const result = await storeFeedbackScreenshot({
      userId: USER_ID,
      file: { name: "photo.jpeg", size: PNG.length, type: "image/jpeg" },
      data: PNG,
      now: 123,
    });
    expect(result).toEqual({
      ok: true,
      url: "https://project.supabase.co/storage/v1/object/public/feedback-screenshots/u/123.jpg",
    });
    expect(fake.from).toHaveBeenCalledWith("feedback-screenshots");
    expect(fake.upload).toHaveBeenCalledWith(`${USER_ID}/123.jpg`, PNG, {
      contentType: "image/jpeg",
      upsert: false,
    });
    expect(fake.getPublicUrl).toHaveBeenCalledWith(`${USER_ID}/123.jpg`);
  });

  it("maps upload failures to a generic English error", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const fake = fakeSupabase({
      uploadError: { name: "StorageApiError", message: "bucket missing" },
    });
    mocks.createServerSupabase.mockResolvedValue(fake.client);
    expect(
      await storeFeedbackScreenshot({
        userId: USER_ID,
        file: { name: "shot.png", size: PNG.length, type: "image/png" },
        data: PNG,
        now: 123,
      }),
    ).toEqual({
      ok: false,
      code: "upload_failed",
      message: "Couldn't upload the screenshot. Try again.",
    });
    expect(errorSpy).toHaveBeenCalledWith("feedback_screenshot_upload_failed", {
      name: "StorageApiError",
    });
  });

  it("treats thrown errors and missing public URLs as upload failures", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.createServerSupabase.mockRejectedValueOnce(new Error("secret details"));
    expect(
      await storeFeedbackScreenshot({
        userId: USER_ID,
        file: { name: "shot.png", size: PNG.length, type: "image/png" },
        data: PNG,
        now: 123,
      }),
    ).toMatchObject({ ok: false, code: "upload_failed" });
    mocks.createServerSupabase.mockResolvedValue(fakeSupabase({ publicUrl: "" }).client);
    expect(
      await storeFeedbackScreenshot({
        userId: USER_ID,
        file: { name: "shot.png", size: PNG.length, type: "image/png" },
        data: PNG,
        now: 123,
      }),
    ).toMatchObject({ ok: false, code: "upload_failed" });
  });
});
