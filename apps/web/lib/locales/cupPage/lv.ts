import type { CupPageMessages } from "./types";

/** The public Weekly Cup page's own texts, Latvian; the keys are English's (`en.ts`). */
export const lv = {
  title: "{cup} — iknedēļas {site} turnīrs",
  description: "Iknedēļas {site} turnīrs: kā notiek izslēgšanas turnīrs reāllaikā, reģistrācija un dalības apstiprināšana, laiks gājienam un balvu fonda sadale.",
  lead: "{cup} ir iknedēļas {site} turnīrs: izslēgšanas turnīrs reāllaikā, kurā var piedalīties ikviens spēlētājs ar kontu. Dalības maksa un balvas ir zelta monētas, spēles virtuālā valūta bez reālas vērtības.",
  contents: "Saturs",
  starts: "Sākas katru nedēļu",
  patrons: "Līdz sākumam ikviens spēlētājs ar kontu var ziedot monētas: puse nonāk balvās, otra puse pazūd no spēles. Mecenāti nēsā nozīmi līdz fināla beigām, un emblēma un trofeja viņiem paliek. Ja turnīru atceļ, visas monētas tiek atdotas.",
  play: "Atvērt turnīru spēlē",
  footer: "{cup} ir daļa no {site}, bezmaksas atvērtā pirmkoda pārlūka spēles.",
  shareImageAlt: "{cup}: turnīra pārskats ar atvērtu reģistrāciju, kurā redzama atpakaļskaitīšana līdz nākamajam startam, balvu fonds un tā sadale finālistiem, ceļš no priekšsacīkstēm līdz finālam un emblēma „Weekly Cup”."
} as const satisfies CupPageMessages;
