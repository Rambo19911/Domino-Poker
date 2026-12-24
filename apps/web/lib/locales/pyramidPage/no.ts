import type { PyramidPageMessages } from "./types";

export const no = {
  title: "Daily Pyramid: Gratis dominokabal, én oppgave om dagen",
  description: "Gratis dominokabal på nett, rett i nettleseren. Løs en pyramide med 28 brikker ved å finne par som gir 12. Én ny oppgave hver dag for alle og ubegrenset øving.",
  lead: "Daily Pyramid er en dominokabal for én: {tiles} brikker med øynene opp i {rows} rader, {pockets} lommer og ett spørsmål. Hvor få lommetrekk trenger du?",
  contents: "Innhold",
  play: "Spill {game}",
  footer: "{game} er en del av {site}, et gratis nettleserspill med åpen kildekode.",
  shareImageAlt: "En pyramide av dominobrikker i sju rader på bordet og Daily Pyramid-emblemet.",
  tableImageAlt: "En pyramide av 28 dominobrikker i sju rader der den nederste raden er ledig, med to tomme lommer under og dagens beste resultater ved siden av.",
  tableImageCaption: "Bordet: ledige brikker er lyse, dekkede er mørke, og de to lommene venter under pyramiden."
} as const satisfies PyramidPageMessages;
