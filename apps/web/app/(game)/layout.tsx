import type { Metadata, Viewport } from "next";
import "../globals.css";
import { appStrings, defaultLocale } from "../../lib/i18n";
import { BootstrapScripts, EarlyScript } from "../../components/BootstrapScripts";
import { ClientErrorReporter } from "../../components/ClientErrorReporter";
import { PwaRegister } from "../../components/PwaRegister";
import { VisitCounter } from "../../components/VisitCounter";
import { SITE_NAME, SITE_URL } from "../../lib/site";

export const metadata: Metadata = {
  // Bāze relatīvo metadatu URL atrisināšanai (canonical, Open Graph). Nāk no
  // `lib/site.ts`, lai kanoniskais domēns paliktu vienā vietā.
  metadataBase: SITE_URL,
  title: {
    // Spēles saknei — pilns, dabisks nosaukums; veidne attiecas uz iespējamām
    // nākamajām šīs saknes lapām.
    default: appStrings[defaultLocale].metadataTitle,
    template: `%s | ${SITE_NAME}`
  },
  description: appStrings[defaultLocale].metadataDescription,
  applicationName: "Domino Poker",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Domino Poker"
  },
  icons: {
    icon: "/icons/icon-192.png",
    apple: "/icons/icon-192.png"
  }
};

export const viewport: Viewport = {
  // Sinhronizēts ar --background (tokens.css); PWA prasa literālu HEX.
  themeColor: "#1b6048",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover"
};

// Chromium offers to install the game when it likes, mostly before React is there to listen: the
// offer is kept on `window`, and `InstallPrompt` is told. Once the game is installed the offer is
// let go here, because `InstallPrompt` may not be on the screen just then.
const INSTALL_CAPTURE = `
  window.addEventListener("beforeinstallprompt", function (event) {
    event.preventDefault();
    window.__dominoInstallPromptEvent = event;
    window.dispatchEvent(new Event("domino:installprompt"));
  });
  window.addEventListener("appinstalled", function () {
    window.__dominoInstallPromptEvent = undefined;
  });
`;

export default function RootLayout({
  children
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // suppressHydrationWarning: tēmas bootstrap (zemāk) drīkst mainīt `<html
    // data-theme>` PIRMS hidratācijas; tas ir gaidīts vienlīmeņa neatbilstības
    // izņēmums (escape hatch), neslēpj bērnu mezglu neatbilstības.
    <html lang={appStrings[defaultLocale].localeCode} suppressHydrationWarning>
      <body>
        {/* Tēmas un stikla bootstrap PIRMS krāsošanas (FOUC). Kopīgs ar publisko
            sakni, tāpēc dzīvo atsevišķā komponentā, nevis kopēts divreiz. */}
        <BootstrapScripts />
        <EarlyScript id="pwa-install-capture" code={INSTALL_CAPTURE} />
        {children}
        <ClientErrorReporter />
        <PwaRegister />
        <VisitCounter page="game" />
      </body>
    </html>
  );
}
