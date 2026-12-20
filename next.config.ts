import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // O deploy em Docker (`Dockerfile`, issue #995) usa o output standalone; local, CI e
  // Playwright continuam com `next start`, que não é compatível com standalone.
  ...(process.env.NEXT_STANDALONE === "1" ? { output: "standalone" as const } : {}),
  reactStrictMode: true,
  // O badge "N" do dev ficava sobre o nome do jogador no canto inferior esquerdo do board (#696).
  devIndicators: { position: "bottom-right" },
  async headers() {
    return [
      {
        // Cosmetics SVGs are static, versioned by id: cache aggressively.
        source: "/cosmetics/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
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
