import type { MetadataRoute } from "next";
import { PWA_THEME_COLORS } from "./site-metadata";

const DESCRIPTION =
  "A fan-made simulator and trainer for the Riftbound card game: play matches, build decks and practice.";

/** PWA manifest: installable shell with practice, decks and the card library (#997). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Riftbound Trainer",
    short_name: "Riftbound",
    description: DESCRIPTION,
    lang: "en",
    start_url: "/play",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: PWA_THEME_COLORS.dark,
    theme_color: PWA_THEME_COLORS.dark,
    categories: ["games", "entertainment"],
    icons: [
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
    shortcuts: [
      { name: "Play vs Bot", short_name: "Play", url: "/play" },
      { name: "Card library", short_name: "Cards", url: "/cards" },
      { name: "Saved decks", short_name: "Decks", url: "/decks" },
    ],
  };
}
