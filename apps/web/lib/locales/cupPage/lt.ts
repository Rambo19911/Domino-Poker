import type { CupPageMessages } from "./types";

/** The public Weekly Cup page's own texts, Lithuanian. Machine-translated from English, to be proofread; the keys are English's (`en.ts`). */
export const lt = {
  title: "{cup} — kassavaitinis {site} turnyras",
  description: "Kassavaitinis {site} turnyras: kaip vyksta atkrintamosios varžybos realiuoju laiku, registracija ir patvirtinimas, laikas ir prizinio fondo dalybos.",
  lead: "{cup} yra kassavaitinis {site} turnyras: atkrintamosios varžybos realiuoju laiku, kuriose gali dalyvauti kiekvienas paskyrą turintis žaidėjas. Dalyvio mokestis ir prizai yra auksinės monetos, virtuali žaidimo valiuta, neturinti tikros vertės.",
  contents: "Turinys",
  starts: "Prasideda kiekvieną savaitę",
  patrons: "Iki pradžios bet kuris paskyrą turintis žaidėjas gali skirti monetų: pusė atitenka prizams, pusė pašalinama iš žaidimo. Rėmėjai nešioja ženkliuką iki finalo pabaigos, o emblemą ir trofėjų pasilieka. Jei turnyras atšaukiamas, grąžinama kiekviena moneta.",
  play: "Atidaryti turnyrą žaidime",
  footer: "{cup} yra {site} dalis — nemokamo atvirojo kodo naršyklės žaidimo.",
  shareImageAlt: "{cup}: turnyro apžvalga su atvira registracija, kurioje matyti laikas iki kito starto, prizinis fondas ir jo dalybos tarp finalininkų, kelias nuo atrankos iki finalo ir „Weekly Cup“ emblema."
} as const satisfies CupPageMessages;
