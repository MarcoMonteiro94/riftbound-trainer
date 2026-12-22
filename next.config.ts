import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // O deploy em Docker (`Dockerfile`, issue #995) usa o output standalone; local, CI e
  // Playwright continuam com `next start`, que não é compatível com standalone.
  ...(process.env.NEXT_STANDALONE === "1" ? { output: "standalone" as const } : {}),
  reactStrictMode: true,
  // O badge "N" do dev ficava sobre o nome do jogador no canto inferior esquerdo do board (#696).
  devIndicators: { position: "bottom-right" },
  async headers() {
    const immutable = [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }];
    return [
      // Cosmetics SVGs are static, versioned by id: cache aggressively. Scope only the
      // asset folders so the authenticated /cosmetics page and its RSC payloads never match.
      { source: "/cosmetics/playmats/:path*", headers: immutable },
      { source: "/cosmetics/cardbacks/:path*", headers: immutable },
      {
        // /cosmetics renders the signed-in account (name, email, Premium status): keep it out
        // of browser and shared caches, like every other protected route (#1179).
        source: "/cosmetics",
        headers: [
          {
            key: "Cache-Control",
            value: "private, no-cache, no-store, max-age=0, must-revalidate",
          },
        ],
      },
      {
        // #1320: the invite token lives in the URL; never cache or leak it via Referer.
        source: "/invite/:token",
        headers: [
          {
            key: "Cache-Control",
            value: "private, no-store, max-age=0, must-revalidate",
          },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
    ];
  },
  images: {
    // Card art from the single catalog source (RiftHunt's sized WebP renders); never copied into the repo.
    // The source art is 744px wide at most: 744 is a real step, so the large preview gets the full
    // art, and q90 keeps the optimizer's re-encode from softening it (the default q75 does).
    qualities: [90],
    deviceSizes: [640, 744, 828, 1080, 1200, 1920],
    imageSizes: [64, 96, 128, 160, 192, 256, 320, 384],
    remotePatterns: [{ protocol: "https", hostname: "images.rifthunt.com", pathname: "/cards/**" }],
  },
};

export default nextConfig;
