import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  images: {
    // Official card art (Riftcodex; RAD from Piltover Archive until Riftcodex publishes it); never copied into the repo.
    remotePatterns: [
      { protocol: "https", hostname: "cmsassets.rgpub.io", pathname: "/sanity/images/**" },
      { protocol: "https", hostname: "cdn.piltoverarchive.com", pathname: "/cards/**" },
      { protocol: "https", hostname: "cdn.piltoverarchive.com", pathname: "/temporary/**" },
    ],
  },
};

export default nextConfig;
