import type { CupPageMessages } from "./types";

/** The public Weekly Cup page's own texts, Polish. Machine-translated from English, to be proofread; the keys are English's (`en.ts`). */
export const pl = {
  title: "{cup} — cotygodniowy turniej {site}",
  description: "Cotygodniowy turniej {site}: jak przebiega turniej eliminacyjny na żywo, zapisy i potwierdzenie obecności, czas gry oraz podział puli nagród.",
  lead: "{cup} to cotygodniowy turniej {site}: turniej eliminacyjny na żywo, w którym może zagrać każdy gracz mający konto. Wpisowe i nagrody to złote monety, wirtualna waluta gry bez realnej wartości.",
  contents: "Spis treści",
  starts: "Start co tydzień",
  patrons: "Do startu każdy gracz z kontem może przekazać monety: połowa trafia do puli nagród, a połowa znika z gry. Patroni noszą odznakę do końca finału i zachowują emblemat oraz trofeum. Jeśli turniej zostanie odwołany, wszystkie monety wracają.",
  play: "Otwórz turniej w grze",
  footer: "{cup} jest częścią {site} — darmowej gry przeglądarkowej o otwartym kodzie źródłowym.",
  shareImageAlt: "{cup}: przegląd turnieju z otwartymi zapisami, a na nim odliczanie do następnego startu, pula nagród i jej podział między finalistów, droga od eliminacji do finału oraz emblemat Weekly Cup."
} as const satisfies CupPageMessages;
