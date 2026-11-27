import type { Metadata } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans } from "next/font/google";
import Providers from "./providers";
import "./globals.css";

const terminalSans = IBM_Plex_Sans({
  variable: "--font-terminal-sans",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

const terminalMono = IBM_Plex_Mono({
  variable: "--font-terminal-mono",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  title: "BTC Derivatives Mechanics Terminal | Dealer Pressure Terrain",
  description: "Institutional 3D Dealer Pressure Terrain, Gamma Exposure (GEX), Vanna, and Charm Mechanics for Bitcoin Options.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      data-theme="dark"
      className={`${terminalSans.variable} ${terminalMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)] font-sans transition-colors duration-150">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
