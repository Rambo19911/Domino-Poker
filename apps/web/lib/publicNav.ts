// Publiskās sadaļas navigācijas un čaulas etiķetes.
//
// Atsevišķi no `publicContent.ts` APZINĀTI: šīs etiķetes importē arī spēles lobijs
// (klienta komponents), un `publicContent.ts` satur visu publisko lapu prozu. Kopā
// tās riskētu ievilkt spēles bundlē vairākus kilobaitus teksta, ko lobijs nekad nerāda.
//
// Tīrs, serverim un klientam drošs modulis: tikai konstantes.

import type { IndexedLocale, PublicPage } from "./site";

export interface PublicChrome {
  readonly navLabel: string;
  /**
   * `classicRules` is the heading of Classic Domino's rules page (`guideTitle` of the
   * game's texts). Written here once more because the lobby reads this module and must
   * not load Classic's texts; a test holds the two equal. `fivesRules` is the same of
   * All Fives. `weeklyCup` is the cup's
   * name as people read it (the cup's `title`), written here once more for the same
   * reason and held equal by a test. `dailyPyramid` is a name, the same in every language.
   */
  readonly nav: Readonly<Record<PublicPage, string>>;
  readonly playCta: string;
  readonly otherLanguageName: string;
  readonly footerNote: string;
  readonly contentsLabel: string;
  readonly rulesSinglePlayer: string;
  readonly rulesMultiplayer: string;
  /** Lobija informācijas bloka virsraksts (saites uz publisko sadaļu). */
  readonly lobbyLinksLabel: string;
}

const CHROME: Record<IndexedLocale, PublicChrome> = {
  en: {
    navLabel: "Domino Poker information",
    nav: {
      home: "Overview",
      rules: "Rules",
      howToPlay: "How to play",
      strategy: "Strategy",
      about: "About",
      dailyPyramid: "Daily Pyramid",
      classicRules: "Classic Domino rules",
      fivesRules: "All Fives rules",
      weeklyCup: "Weekly Challenge"
    },
    playCta: "Play Domino Poker",
    otherLanguageName: "Latviski",
    footerNote: "Domino Poker is a free, open-source browser game.",
    contentsLabel: "Contents",
    rulesSinglePlayer: "Single-player rules",
    rulesMultiplayer: "Multiplayer rules",
    lobbyLinksLabel: "Learn more"
  },
  lv: {
    navLabel: "Domino Poker informācija",
    nav: {
      home: "Pārskats",
      rules: "Noteikumi",
      howToPlay: "Kā spēlēt",
      strategy: "Stratēģija",
      about: "Par spēli",
      dailyPyramid: "Daily Pyramid",
      classicRules: "Classic Domino noteikumi",
      fivesRules: "All Fives noteikumi",
      weeklyCup: "Nedēļas izaicinājums"
    },
    playCta: "Spēlēt Domino Poker",
    otherLanguageName: "English",
    footerNote: "Domino Poker ir bezmaksas, atvērtā pirmkoda pārlūka spēle.",
    contentsLabel: "Saturs",
    rulesSinglePlayer: "Viena spēlētāja noteikumi",
    rulesMultiplayer: "Daudzspēlētāju noteikumi",
    lobbyLinksLabel: "Uzzināt vairāk"
  }
};

export function getPublicChrome(locale: IndexedLocale): PublicChrome {
  return CHROME[locale];
}
