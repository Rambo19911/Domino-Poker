import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";

import "./link.css";
import { BootstrapScripts } from "../../components/BootstrapScripts";
import { SITE_URL } from "../../lib/site";

export const metadata: Metadata = { metadataBase: SITE_URL };

export const viewport: Viewport = {
  // As in the game's layout: the browser's bar does not change its colour on the way to the lobby.
  themeColor: "#1b6048",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover"
};

/**
 * The root of the links players send each other. No code of the game and no visit counter: the page is gone in a moment,
 * and the lobby after it counts the visit.
 */
export default function LinkLayout({ children }: { readonly children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <BootstrapScripts />
        {children}
      </body>
    </html>
  );
}
