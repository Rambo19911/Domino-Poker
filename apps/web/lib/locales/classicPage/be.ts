import type { ClassicPageMessages } from "./types";

/** The public Classic Domino rules page's own texts, Belarusian. Machine-translated from English, to be proofread; the keys are English's (`en.ts`). */
export const be = {
  title: "Правілы Classic Domino — як гуляць у класічнае даміно анлайн",
  description: "Як гуляць у Classic Domino, класічнае даміно на чатырох: раздача, хто пачынае, хады і пас, заблакаваны раўнд, ачкі, адкрытыя пакоі і банк.",
  lead: "Classic Domino: прыстаўляйце косткі да вольных канцоў рада, першымі пазбаўцеся ўсіх касцей і гуляйце да абранай колькасці ачкоў, ад {min} да {max}, супраць ботаў або сапраўдных гульцоў.",
  contents: "Змест",
  play: "Гуляць у {game}",
  footer: "{game} — частка {site}, бясплатнай браўзернай гульні з адкрытым кодам.",
  shareImageAlt: "Стол Classic Domino пасярод раўнда: рад костак у цэнтры, рука гульца ўнізе, табліца ачкоў з вольнымі канцамі і эмблема Classic Domino.",
  tableImageAlt: "Стол Classic Domino супраць трох ботаў: шэсць костак у рад у цэнтры, рука гульца ўнізе з падсвечанымі косткамі, якімі можна хадзіць, і табліца ачкоў, што паказвае вольныя канцы.",
  tableImageCaption: "Стол: рад расце з абодвух канцоў, а табліца ачкоў паказвае, якія лікі можна паставіць далей."
} as const satisfies ClassicPageMessages;
