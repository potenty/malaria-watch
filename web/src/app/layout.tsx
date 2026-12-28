import type { Metadata } from "next";
import { Inter, IBM_Plex_Mono, Unbounded } from "next/font/google";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });

// Display face, hero only. Two weights: the headline and nothing else needs it,
// so the payload stays small.
const unbounded = Unbounded({
  subsets: ["latin"],
  weight: ["500", "700"],
  variable: "--font-display",
  display: "swap",
});
const plexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-plex-mono",
});

export const metadata: Metadata = {
  title: "MalariaWatch — pfhrp2/pfhrp3 surveillance intelligence",
  description:
    "Genomic surveillance intelligence for Plasmodium falciparum pfhrp2/pfhrp3 gene deletions. Does not diagnose malaria.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body
        className={`${inter.variable} ${plexMono.variable} ${unbounded.variable} antialiased`}
      >
        {children}
      </body>
    </html>
  );
}
