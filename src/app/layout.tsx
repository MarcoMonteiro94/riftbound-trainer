import type { Metadata, Viewport } from "next";
import { Archivo, Barlow, JetBrains_Mono } from "next/font/google";
import { headers } from "next/headers";
import type { ReactNode } from "react";
import { MusicProvider } from "@/components/audio/MusicProvider";
import { OfflineProvider } from "@/components/offline/OfflineProvider";
import { SiteShell } from "@/components/shell/SiteShell";
import { THEME_INIT_SCRIPT } from "@/components/shell/theme";
import { canUseBetaFeatures } from "@/lib/auth/beta";
import { getViewer } from "@/lib/auth/profile";
import { PWA_THEME_COLORS, resolveSiteOrigin } from "./site-metadata";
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
    manifest: "/manifest.webmanifest",
    appleWebApp: {
      capable: true,
      title: "Riftbound Trainer",
      statusBarStyle: "black-translucent",
    },
    icons: {
      icon: [{ url: "/icon.svg", type: "image/svg+xml" }],
      apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
    },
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

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: PWA_THEME_COLORS.dark },
    { media: "(prefers-color-scheme: light)", color: PWA_THEME_COLORS.light },
  ],
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const viewer = await getViewer();
  const shellViewer = viewer
    ? {
        email: viewer.user.email,
        displayName:
          viewer.profile?.displayName ??
          viewer.user.displayName ??
          viewer.user.email?.split("@")[0] ??
          null,
        premium: viewer.premium,
        beta: canUseBetaFeatures(viewer.user),
      }
    : null;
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
        <OfflineProvider signedIn={viewer !== null}>
          <MusicProvider>
            <SiteShell viewer={shellViewer}>{children}</SiteShell>
          </MusicProvider>
        </OfflineProvider>
      </body>
    </html>
  );
}
