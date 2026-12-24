import type { FivesPageMessages } from "./types";

export const ro = {
  title: "Reguli domino All Fives — Cum se joacă online",
  description: "Cum se joacă domino All Fives online: capete deschise, pivotul, puncte pentru multipli de cinci, terminarea pieselor, runde blocate și sfârșitul partidei.",
  lead: "All Fives: potrivește piesele la capetele deschise, punctează ori de câte ori suma lor e multiplu de cinci și joacă până la punctajul ales de tine, de la {min} la {max}, împotriva boților sau a jucătorilor reali.",
  contents: "Cuprins",
  play: "Joacă {game}",
  footer: "{game} face parte din {site}, un joc de browser gratuit și open-source.",
  shareImageAlt: "O masă de All Fives în mijlocul unei runde: piese așezate în cruce cu un număr la fiecare capăt deschis, mâna jucătorului în partea de jos și emblema All Fives.",
  tableImageAlt: "O masă de All Fives împotriva a trei boți: piese așezate în patru direcții pornind din pivot, un număr la fiecare capăt deschis, suma lor deasupra mâinii și punctele tuturor celor patru jucători în dreapta.",
  tableImageCaption: "Masa: numărul de la fiecare capăt arată cât valorează acum, iar suma decide dacă următoarea piesă aduce puncte."
} as const satisfies FivesPageMessages;
