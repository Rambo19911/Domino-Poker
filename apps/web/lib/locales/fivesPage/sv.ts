import type { FivesPageMessages } from "./types";

export const sv = {
  title: "Regler för All Fives-domino — så spelar du online",
  description: "Så spelar du All Fives online: öppna ändar, korsbrickan, poäng för summor delbara med fem, att lägga sista brickan, blockerade ronder och slutet på matchen.",
  lead: "All Fives: matcha de öppna ändarna, få poäng varje gång summan blir delbar med fem och spela till det poängmål du väljer, från {min} till {max}, mot bottar eller riktiga spelare.",
  contents: "Innehåll",
  play: "Spela {game}",
  footer: "{game} är en del av {site}, ett gratis webbläsarspel med öppen källkod.",
  shareImageAlt: "Ett All Fives-bord mitt i en rond: brickor lagda i ett kors med ett tal vid varje öppen ände, spelarens hand längs nederkanten och All Fives-emblemet.",
  tableImageAlt: "Ett All Fives-bord mot tre bottar: brickor lagda från korsbrickan i fyra riktningar, ett tal vid varje öppen ände, deras summa ovanför handen och alla fyra spelares poäng till höger.",
  tableImageCaption: "Bordet: talet vid varje ände visar vad den är värd nu, och summan avgör om nästa bricka ger poäng."
} as const satisfies FivesPageMessages;
