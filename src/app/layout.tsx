import type { Metadata } from "next";
import { Inter, JetBrains_Mono, Marcellus } from "next/font/google";
import type { ReactNode } from "react";
import { SiteShell } from "@/components/shell/SiteShell";
import { THEME_INIT_SCRIPT } from "@/components/shell/theme";
import "./globals.css";

const marcellus = Marcellus({ weight: "400", subsets: ["latin"], variable: "--font-marcellus" });
const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
const jetbrainsMono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-jetbrains-mono" });

const DESCRIPTION =
  "A fan-made simulator and trainer for the Riftbound card game: play matches, build decks and practice.";

export const metadata: Metadata = {
  metadataBase: new URL("http://localhost:3000"),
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

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${marcellus.variable} ${inter.variable} ${jetbrainsMono.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body>
        <SiteShell>{children}</SiteShell>
      </body>
    </html>
  );
}
