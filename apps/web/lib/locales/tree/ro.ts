import type { TreeMessages } from "./types";

export const ro = {
  treeStep1: "Vlăstar",
  treeStep2: "Puiet",
  treeStep3: "Copac cu monede",
  treeStep4: "Copac cu coroane",
  treeStep5: "Copac cu stele",
  treePlantTitle: "Plantează-ți copacul",
  treePlantText: "Plantează-l o singură dată, cu monede. După aceea, în fiecare zi în care termini un joc, îți dă un fruct cu monede. Mai multe zile jucate și mai multe monede îl fac să crească. O zi fără joc nu costă nimic.",
  treeText: {
    one: "{count} zi jucată până acum. În fiecare zi în care termini un joc crește un fruct; ultimele {keep} te așteaptă.",
    few: "{count} zile jucate până acum. În fiecare zi în care termini un joc crește un fruct; ultimele {keep} te așteaptă.",
    other: "{count} de zile jucate până acum. În fiecare zi în care termini un joc crește un fruct; ultimele {keep} te așteaptă."
  },
  treeCollect: "Culege {coins}",
  treeNoFruit: "Niciun fruct acum. Termină un joc azi și crește unul.",
  treeCollected: "Ai cules azi. Un nou fruct crește în următoarea zi jucată.",
  treePerDay: "{coins} pe zi jucată",
  treePayback: {
    one: "se amortizează în {count} zi jucată",
    few: "se amortizează în {count} zile jucate",
    other: "se amortizează în {count} de zile jucate"
  },
  treeNeedsDays: {
    one: "necesită {count} zi",
    few: "necesită {count} zile",
    other: "necesită {count} de zile"
  },
  treeNow: "Acum",
  treeGrown: "Crescut",
  treePlant: "Plantează-l pentru {coins}",
  treeGrow: "Crește-l pentru {coins}",
  treeCoinsShort: "{have} din {price} de monede",
  treeDaysShort: {
    one: "Încă {count} zi jucată ca să crească",
    few: "Încă {count} zile jucate ca să crească",
    other: "Încă {count} de zile jucate ca să crească"
  },
  treeAskPlant: {
    one: "Plantezi un {name} pentru {price} de monede? Adaugă {coins} de monede la fiecare zi jucată, așa că se amortizează în {count} zi jucată. Acțiunea nu poate fi anulată.",
    few: "Plantezi un {name} pentru {price} de monede? Adaugă {coins} de monede la fiecare zi jucată, așa că se amortizează în {count} zile jucate. Acțiunea nu poate fi anulată.",
    other: "Plantezi un {name} pentru {price} de monede? Adaugă {coins} de monede la fiecare zi jucată, așa că se amortizează în {count} de zile jucate. Acțiunea nu poate fi anulată."
  },
  treeAskGrow: {
    one: "Îl crești până la {name} pentru {price} de monede? Adaugă {coins} de monede la fiecare zi jucată, așa că se amortizează în {count} zi jucată. Acțiunea nu poate fi anulată.",
    few: "Îl crești până la {name} pentru {price} de monede? Adaugă {coins} de monede la fiecare zi jucată, așa că se amortizează în {count} zile jucate. Acțiunea nu poate fi anulată.",
    other: "Îl crești până la {name} pentru {price} de monede? Adaugă {coins} de monede la fiecare zi jucată, așa că se amortizează în {count} de zile jucate. Acțiunea nu poate fi anulată."
  },
  treeAskNo: "Nu acum",
  treeAskYes: "Crește-l",
  treeFull: "Copacul tău a crescut complet.",
  treeReset: "O nouă zi în {time}",
  treeOnCard: "Copacul Domino: {name}",
  treeError: "Acțiunea nu a reușit acum. Încearcă din nou."
} as const satisfies TreeMessages;
