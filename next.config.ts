import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  images: {
    // Card art from the single catalog source (RiftHunt's sized WebP renders); never copied into the repo.
    remotePatterns: [{ protocol: "https", hostname: "images.rifthunt.com", pathname: "/cards/**" }],
  },
};

export default nextConfig;
