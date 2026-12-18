import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { LanguageProvider } from "@/shared/i18n/useLanguage";

/** Allo (SIL OFL 1.1): variable weight, optical size and roundness ("ROND"). */
const allo = localFont({
  src: "../../node_modules/allo-font/fonts/webfonts/AlloVariable.woff2",
  weight: "100 900",
  style: "normal",
  variable: "--font-allo",
  display: "swap",
  fallback: ["system-ui", "Segoe UI", "sans-serif"],
});

const marquee = localFont({
  src: "../../node_modules/@fontsource/lilita-one/files/lilita-one-latin-400-normal.woff2",
  variable: "--font-marquee",
  weight: "400",
  display: "swap",
  preload: false,
});

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#064a3e",
};

export const metadata: Metadata = {
  title: "Blackjack Online - Play with Friends",
  description: "Online multiplayer blackjack game. Create a room and play with friends!",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es" className={`${allo.variable} ${marquee.variable}`}>
      <body>
        <LanguageProvider>
          {children}
        </LanguageProvider>
      </body>
    </html>
  );
}
