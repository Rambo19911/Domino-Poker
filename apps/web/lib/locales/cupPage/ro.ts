import type { CupPageMessages } from "./types";

/** The public Weekly Cup page's own texts, Romanian. Machine-translated from English, to be proofread; the keys are English's (`en.ts`). */
export const ro = {
  title: "{cup} — turneul săptămânal {site}",
  description: "Turneul săptămânal {site}: cum se joacă turneul eliminatoriu în timp real, înscrierea și check-in-ul, timpul de joc și împărțirea fondului de premii.",
  lead: "{cup} este turneul săptămânal {site}: un turneu eliminatoriu, în timp real, deschis oricărui jucător cu cont. Taxa de intrare și premiile sunt monede de aur, moneda virtuală a jocului, fără valoare reală.",
  contents: "Cuprins",
  starts: "Începe în fiecare săptămână",
  patrons: "Până la start, orice jucător cu cont poate oferi monede: jumătate merge la premii, iar jumătate iese din joc. Susținătorii poartă o insignă până la sfârșitul finalei și păstrează o emblemă și un trofeu. Dacă turneul este anulat, fiecare monedă se întoarce.",
  play: "Deschide turneul în joc",
  footer: "{cup} face parte din {site}, un joc de browser gratuit și open source.",
  shareImageAlt: "{cup}: prezentarea turneului cu înscrierile deschise, cu numărătoarea inversă până la următorul start, fondul de premii și împărțirea lui între finaliști, drumul de la calificări la finală și emblema Weekly Cup."
} as const satisfies CupPageMessages;
