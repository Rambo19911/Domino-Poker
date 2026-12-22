import type { Metadata } from "next";
import type { ReactNode } from "react";

import "../globals.css";

export const metadata: Metadata = {
  title: "Domino Poker, for its builders",
  robots: { index: false }
};

/** Pages for the people who build the game. Each of them answers 404 on the site by itself: a layout that does it still sends the page along. */
export default function DevLayout({ children }: { readonly children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
