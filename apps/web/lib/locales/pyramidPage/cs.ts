import type { PyramidPageMessages } from "./types";

export const cs = {
  title: "Daily Pyramid: Domino solitaire zdarma, jeden hlavolam denně",
  description: "Domino solitaire online zdarma v prohlížeči. Rozeberte pyramidu z 28 kamenů po dvojicích se součtem 12. Nový hlavolam denně pro všechny a neomezený trénink.",
  lead: "Daily Pyramid je dominový hlavolam pro jednoho: {tiles} kamenů lícem nahoru v {rows} řadách, {pockets} kapsy a jedna otázka. S kolika odloženími si vystačíte?",
  contents: "Obsah",
  play: "Hrát {game}",
  footer: "{game} je součástí prohlížečové hry {site}, která je zdarma a open-source.",
  shareImageAlt: "Pyramida z dominových kamenů v sedmi řadách na stole a znak Daily Pyramid.",
  tableImageAlt: "Pyramida z 28 dominových kamenů v sedmi řadách s volnou spodní řadou, pod ní dvě prázdné kapsy a vedle nejlepší výsledky dne.",
  tableImageCaption: "Stůl: volné kameny jsou světlé, zakryté jsou tmavé a pod pyramidou čekají obě kapsy."
} as const satisfies PyramidPageMessages;
