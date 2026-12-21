import type { ClassicPageMessages } from "./types";

/** The public Classic Domino rules page's own texts, Swedish. Machine-translated from English, to be proofread; the keys are English's (`en.ts`). */
export const sv = {
  title: "Regler för Classic Domino — så spelar du klassisk domino online",
  description: "Så spelar du Classic Domino, klassisk domino för fyra: given, vem som börjar, drag och pass, blockerad rond, poäng, öppna rum och potten.",
  lead: "Classic Domino: lägg brickor mot radens öppna ändar, bli först av med alla dina brickor och spela till den poäng du väljer, från {min} till {max}, mot bottar eller riktiga spelare.",
  contents: "Innehåll",
  play: "Spela {game}",
  footer: "{game} är en del av {site}, ett gratis webbläsarspel med öppen källkod.",
  shareImageAlt: "Bordet i Domino Poker mitt i en rond: fyra dominohänder runt ett grönt bord, sticket i mitten, rondens poängtavla och emblemet för Domino Poker."
} as const satisfies ClassicPageMessages;
