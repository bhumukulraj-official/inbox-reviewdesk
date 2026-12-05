import type { Metadata } from "next";
import { Fraunces, Source_Sans_3 } from "next/font/google";
import type { ReactNode } from "react";

import "./globals.css";

const sourceSans = Source_Sans_3({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-sans",
});

const fraunces = Fraunces({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-display",
});

export const metadata: Metadata = {
  title: "ReviewDesk",
  description: "Seeded review-reply pilot for one operator and one location.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${sourceSans.variable} ${fraunces.variable}`}>
      <body>
        <a className="skip-link" href="#content">
          Skip to content
        </a>
        <div className="app-shell">
          <header className="app-header">
            <p className="brand">ReviewDesk</p>
            <p className="brand-tag">One location · seeded replies</p>
          </header>
          {children}
        </div>
      </body>
    </html>
  );
}
