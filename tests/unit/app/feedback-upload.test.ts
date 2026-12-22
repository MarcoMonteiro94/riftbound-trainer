import { afterEach, describe, expect, it, vi } from "vitest";
import { uploadFeedbackScreenshot } from "@/lib/feedback-upload";

function pngFile(name = "shot.png", type = "image/png"): File {
  return new File(["png"], name, { type });
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("uploadFeedbackScreenshot (#1232)", () => {
  it("posts the file to the server upload route and returns the URL", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      jsonResponse(200, {
        url: "https://example.test/storage/v1/object/public/feedback-screenshots/u/shot.png",
      }),
    );
    const result = await uploadFeedbackScreenshot(pngFile());
    expect(result).toEqual({
      ok: true,
      url: "https://example.test/storage/v1/object/public/feedback-screenshots/u/shot.png",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("/api/feedback/screenshot");
    expect(init?.method).toBe("POST");
    const body = init?.body as FormData;
    expect(body).toBeInstanceOf(FormData);
    expect((body.get("file") as File).name).toBe("shot.png");
  });

  it("returns the server's English error message on failure", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse(401, { error: "unauthorized", message: "Sign in to continue." }),
    );
    expect(await uploadFeedbackScreenshot(pngFile())).toEqual({
      ok: false,
      error: "Sign in to continue.",
    });

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse(503, {
        error: "unavailable",
        message: "Screenshot upload isn't configured.",
      }),
    );
    expect(await uploadFeedbackScreenshot(pngFile())).toEqual({
      ok: false,
      error: "Screenshot upload isn't configured.",
    });
  });

  it("falls back to a generic message on network or malformed responses", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new Error("offline"));
    expect(await uploadFeedbackScreenshot(pngFile())).toEqual({
      ok: false,
      error: "Couldn't upload the screenshot. Try again.",
    });

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(jsonResponse(200, {}));
    expect(await uploadFeedbackScreenshot(pngFile())).toEqual({
      ok: false,
      error: "Couldn't upload the screenshot. Try again.",
    });

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response("not json", { status: 500 }));
    expect(await uploadFeedbackScreenshot(pngFile())).toEqual({
      ok: false,
      error: "Couldn't upload the screenshot. Try again.",
    });
  });

  it("rejects invalid files before making a request", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch");
    expect(await uploadFeedbackScreenshot(pngFile("notes.txt", "text/plain"))).toEqual({
      ok: false,
      error: "Attach an image file (PNG, JPG, WebP or GIF).",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
