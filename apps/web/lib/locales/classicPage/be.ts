import type { ClassicPageMessages } from "./types";

/** The public Classic Domino rules page's own texts, Belarusian. Machine-translated from English, to be proofread; the keys are English's (`en.ts`). */
export const be = {
  title: "Правілы Classic Domino — як гуляць у класічнае даміно анлайн",
  description: "Як гуляць у Classic Domino, класічнае даміно на чатырох: раздача, хто пачынае, хады і пас, заблакаваны раўнд, ачкі, адкрытыя пакоі і банк.",
  lead: "Classic Domino: прыстаўляйце косткі да вольных бакоў рада, першымі пазбаўцеся ўсіх касцей і гуляйце да абранай колькасці ачкоў, ад {min} да {max}, супраць ботаў або сапраўдных гульцоў.",
  contents: "Змест",
  play: "Гуляць у {game}",
  footer: "{game} — частка {site}, бясплатнай браўзернай гульні з адкрытым кодам.",
  shareImageAlt: "Стол Domino Poker пасярод раўнда: чатыры рукі з касцямі даміно вакол зялёнага стала, узятка ў цэнтры, табліца вынікаў раўнда і эмблема Domino Poker."
} as const satisfies ClassicPageMessages;
