import type { Metadata } from "next";
import { Inter, IBM_Plex_Mono } from "next/font/google";
import Providers from "./providers";
import "./globals.css";

const terminalSans = Inter({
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
  title: "Beatcoin | BTC Derivatives Terminal",
  description: "Explore Bitcoin charts, order flow, options exposure and call wall strength.",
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
