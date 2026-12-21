import type { ClassicPageMessages } from "./types";

/** The public Classic Domino rules page's own texts, Romanian. Machine-translated from English, to be proofread; the keys are English's (`en.ts`). */
export const ro = {
  title: "Regulile Classic Domino — cum se joacă domino clasic online",
  description: "Cum se joacă Classic Domino, domino clasic în patru: împărțirea pieselor, cine începe, mutări și pas, runda blocată, puncte, camere deschise și potul.",
  lead: "Classic Domino: potrivește piesele la capetele deschise ale șirului, rămâi primul fără piese și joacă până la numărul de puncte ales de tine, de la {min} la {max}, împotriva boților sau a jucătorilor reali.",
  contents: "Cuprins",
  play: "Joacă {game}",
  footer: "{game} face parte din {site}, un joc de browser gratuit și open source.",
  shareImageAlt: "O masă de Classic Domino în mijlocul unei runde: șirul de piese în centru, mâna jucătorului în partea de jos, tabela de scor cu capetele deschise și emblema Classic Domino.",
  tableImageAlt: "O masă de Classic Domino împotriva a trei boți: șase piese în șir în centru, mâna jucătorului în partea de jos cu piesele jucabile evidențiate și tabela de scor care arată capetele deschise.",
  tableImageCaption: "Masa: șirul crește la ambele capete, iar tabela de scor arată ce numere pot fi jucate în continuare."
} as const satisfies ClassicPageMessages;
