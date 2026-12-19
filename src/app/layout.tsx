import type { Metadata } from "next";
import { Archivo, Barlow, JetBrains_Mono } from "next/font/google";
import { headers } from "next/headers";
import type { ReactNode } from "react";
import { MusicProvider } from "@/components/audio/MusicProvider";
import { SiteShell } from "@/components/shell/SiteShell";
import { THEME_INIT_SCRIPT } from "@/components/shell/theme";
import { resolveSiteOrigin } from "./site-metadata";
import "./globals.css";

const archivo = Archivo({
  subsets: ["latin"],
  weight: ["500", "600", "700", "800"],
  variable: "--font-archivo",
});
const barlow = Barlow({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-barlow",
});
const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-jetbrains-mono",
});

const DESCRIPTION =
  "A fan-made simulator and trainer for the Riftbound card game: play matches, build decks and practice.";

export async function generateMetadata(): Promise<Metadata> {
  const requestHeaders = await headers();
  const metadataBase = resolveSiteOrigin({
    configured: process.env.SITE_URL ?? process.env.NEXT_PUBLIC_SITE_URL,
    host: requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host"),
    proto: requestHeaders.get("x-forwarded-proto"),
    port: process.env.PORT,
  });
  return {
    metadataBase,
    title: "Riftbound Trainer",
    description: DESCRIPTION,
    applicationName: "Riftbound Trainer",
    icons: { icon: [{ url: "/icon.svg", type: "image/svg+xml" }] },
    openGraph: {
      title: "Riftbound Trainer",
      description: DESCRIPTION,
      type: "website",
      siteName: "Riftbound Trainer",
    },
    twitter: {
      card: "summary_large_image",
      title: "Riftbound Trainer",
      description: DESCRIPTION,
    },
  };
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${archivo.variable} ${barlow.variable} ${jetbrainsMono.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body>
        <MusicProvider>
          <SiteShell>{children}</SiteShell>
        </MusicProvider>
      </body>
    </html>
  );
}
