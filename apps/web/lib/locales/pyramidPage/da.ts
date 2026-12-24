import type { PyramidPageMessages } from "./types";

export const da = {
  title: "Daily Pyramid: Gratis online dominokabale, én opgave om dagen",
  description: "En gratis dominokabale i din browser. Løs en pyramide med 28 brikker ved at fjerne par, der giver 12. Én ny opgave om dagen til alle og ubegrænset træning.",
  lead: "Daily Pyramid er en dominokabale for én: {tiles} brikker med forsiden opad i {rows} rækker, {pockets} lommer og ét spørgsmål. Hvor få lommetræk kan du nøjes med?",
  contents: "Indhold",
  play: "Spil {game}",
  footer: "{game} er en del af {site}, et gratis browserspil med åben kildekode.",
  shareImageAlt: "En pyramide af dominobrikker i syv rækker på bordet og Daily Pyramid-emblemet.",
  tableImageAlt: "En pyramide af 28 dominobrikker i syv rækker med den nederste række fri, to tomme lommer nedenunder og dagens bedste resultater ved siden af.",
  tableImageCaption: "Bordet: frie brikker er lyse, dækkede er mørke, og de to lommer venter under pyramiden."
} as const satisfies PyramidPageMessages;
