import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  images: {
    // Official card art (Riftcodex data); never copied into the repo.
    remotePatterns: [
      { protocol: "https", hostname: "cmsassets.rgpub.io", pathname: "/sanity/images/**" },
    ],
  },
};

export default nextConfig;
