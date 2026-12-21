import type { ClassicPageMessages } from "./types";

/** The public Classic Domino rules page's own texts, Swedish. Machine-translated from English, to be proofread; the keys are English's (`en.ts`). */
export const sv = {
  title: "Regler för Classic Domino — så spelar du klassisk domino online",
  description: "Så spelar du Classic Domino, klassisk domino för fyra: given, vem som börjar, drag och pass, blockerad rond, poäng, öppna rum och potten.",
  lead: "Classic Domino: lägg brickor mot radens öppna ändar, bli först av med alla dina brickor och spela till den poäng du väljer, från {min} till {max}, mot bottar eller riktiga spelare.",
  contents: "Innehåll",
  play: "Spela {game}",
  footer: "{game} är en del av {site}, ett gratis webbläsarspel med öppen källkod.",
  shareImageAlt: "Ett bord i Classic Domino mitt i en runda: raden av brickor i mitten, spelarens hand längst ned, poängtavlan med de öppna ändarna och emblemet för Classic Domino.",
  tableImageAlt: "Ett bord i Classic Domino mot tre bottar: sex brickor i en rad i mitten, spelarens hand längst ned med de spelbara brickorna markerade och poängtavlan som visar de öppna ändarna.",
  tableImageCaption: "Bordet: raden växer åt båda håll, och poängtavlan visar vilka tal som kan spelas härnäst."
} as const satisfies ClassicPageMessages;
