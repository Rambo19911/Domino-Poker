import type { TeamsPageMessages } from "./types";

export const lt = {
  title: "{site} „Teams“: vienas iždas, kristalas, bendri privalumai",
  titleFirst: "{site} „Teams“: dešimt žaidėjų, vienas iždas, vienas herbas",
  description: "Kaip veikia komandos nemokamame naršykliniame domino žaidime „{site}“: komandos kūrimas, bendras iždas, augantis kristalas ir jo privalumai.",
  descriptionFirst: "Kaip veikia komandos nemokamame naršykliniame domino žaidime „{site}“: komandos kūrimas, herbas, bendras iždas ir komandos pokalbis.",
  lead: "Žaidime „{site}“ iki {members} žaidėjų gali susiburti į komandą. Jie turi bendrą monetų iždą ir kristalą, kuris auga ir atrakina privalumus visiems.",
  leadCrystal: "Žaidime „{site}“ iki {members} žaidėjų gali susiburti į komandą. Jie turi bendrą monetų iždą ir kristalą, kuris auga ir išmoka monetas į iždą.",
  contents: "Turinys",
  coins: "Monetos yra tik žaidimo pinigai. Jų negalima pirkti ar parduoti, o už žaidimo ribų jos neturi jokios vertės.",
  play: "Atidaryti „Teams“",
  footer: "„Teams“ yra nemokamo atvirojo kodo naršyklinio žaidimo „{site}“ dalis.",
  crestImageAlt: "Dešimt domino kauliukų, išdėliotų puslankiu aplink komandos herbą: auksinė pelėda žaliame skyde.",
  bankImageAlt: "Atviras seifas, pilnas aukso monetų, o dar dalis jų paberta ant juodo marmuro stalo.",
  crystalImageAlt: "Didelis violetinis kristalas su auksine karūna, apsuptas mažesnių mėlynų ir žalių kristalų, ant juodo marmuro stovo.",
  shareImageAlt: "Didelis kristalas ant marmurinio pjedestalo su komandos herbu, o aplink — maži kristalo privalumų paveikslėliai.",
  shareImageAltCrystal: "Didelis žalias kristalas su domino kauliuku viduje ant juodo marmuro ir aukso stovo tarp kolonų.",
  tableImageAlt: "„Teams“ ekranas: kairėje — iždas, prašymai ir nariai, viduryje — kristalas, o dešinėje — komandos pokalbis.",
  tableImageCaption: "„Teams“ ekranas: iždas ir nariai, kristalas ir pokalbis."
} as const satisfies TeamsPageMessages;
