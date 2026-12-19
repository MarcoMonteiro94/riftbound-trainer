import { describe, expect, it } from "vitest";
import { resolveSiteOrigin } from "@/app/site-metadata";

describe("site metadata origin", () => {
  it("uses the configured public site URL when present", () => {
    expect(
      resolveSiteOrigin({
        configured: "https://trainer.example.com/decks",
        host: "localhost:3100",
        proto: "http",
      }).origin,
    ).toBe("https://trainer.example.com");
  });

  it("falls back to the request origin on the production port", () => {
    expect(resolveSiteOrigin({ host: "localhost:3100", proto: "http" }).origin).toBe(
      "http://localhost:3100",
    );
  });

  it("uses the first forwarded host and proto behind a proxy", () => {
    expect(
      resolveSiteOrigin({
        host: "trainer.example.com, internal:3000",
        proto: "https, http",
      }).origin,
    ).toBe("https://trainer.example.com");
  });

  it("infers http for local hosts and https for public hosts without a proto header", () => {
    expect(resolveSiteOrigin({ host: "127.0.0.1:3101" }).origin).toBe("http://127.0.0.1:3101");
    expect(resolveSiteOrigin({ host: "trainer.example.com" }).origin).toBe(
      "https://trainer.example.com",
    );
  });

  it("ignores an invalid configured value and never fixes a hardcoded port", () => {
    expect(resolveSiteOrigin({ configured: "not a url", host: "localhost:3100" }).origin).toBe(
      "http://localhost:3100",
    );
    expect(resolveSiteOrigin({}).origin).toBe("http://localhost");
  });
});
