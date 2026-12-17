"use client";

import "./globals.css";
import { ErrorScreen, type ErrorScreenProps } from "../components/ErrorScreen";

// Pēdējā robeža: kļūda pašā root layout. Next.js šajā gadījumā aizstāj visu dokumentu,
// tāpēc šai lapai pašai jānes `<html>` un `<body>` (tāpat kā `global-not-found`).
export default function GlobalError(props: ErrorScreenProps) {
  return (
    <html lang="en">
      <body>
        <ErrorScreen {...props} />
      </body>
    </html>
  );
}
