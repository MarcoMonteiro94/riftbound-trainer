import type { MetadataRoute } from "next";

/** Site inteiro fora dos buscadores (#1307): convite-only. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      disallow: "/",
    },
  };
}
