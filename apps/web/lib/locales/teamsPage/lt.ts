import type { TeamsPageMessages } from "./types";

export const lt = {
  title: "{site} „Teams“: vienas iždas, kristalas, bendri privalumai",
  titleFirst: "{site} „Teams“: dešimt žaidėjų, vienas iždas, vienas herbas",
  description: "Kaip veikia komandos nemokamame naršykliniame domino žaidime „{site}“: komandos kūrimas, bendras iždas, augantis kristalas ir jo privalumai.",
  descriptionFirst: "Kaip veikia komandos nemokamame naršykliniame domino žaidime „{site}“: komandos kūrimas, herbas, bendras iždas ir komandos pokalbis.",
  lead: "Žaidime „{site}“ iki {members} žaidėjų gali susiburti į komandą. Jie turi bendrą monetų iždą ir kristalą, kuris auga ir atrakina privalumus visiems.",
  leadFirst: "Žaidime „{site}“ iki {members} žaidėjų gali susiburti į komandą su herbu, bendru monetų iždu ir savo pokalbiu.",
  leadCrystal: "Žaidime „{site}“ iki {members} žaidėjų gali susiburti į komandą. Jie turi bendrą monetų iždą ir kristalą, kuris auga ir išmoka monetas į iždą.",
  contents: "Turinys",
  coins: "Monetos yra tik žaidimo pinigai. Jų negalima pirkti ar parduoti, o už žaidimo ribų jos neturi jokios vertės.",
  play: "Atidaryti „Teams“",
  footer: "„Teams“ yra nemokamo atvirojo kodo naršyklinio žaidimo „{site}“ dalis.",
  crestImageAlt: "Dešimt domino kauliukų, išdėliotų puslankiu aplink komandos herbą: auksinė pelėda žaliame skyde.",
  bankImageAlt: "Atviras seifas, pilnas aukso monetų, o dar dalis jų paberta ant juodo marmuro stalo.",
  shareImageAlt: "Didelis kristalas ant marmurinio pjedestalo su komandos herbu, o aplink — maži kristalo privalumų paveikslėliai.",
  shareImageAltFirst: "Komandos herbas: auksinė pelėda skyde ant juodo marmuro pjedestalo tarp žalių kolonų.",
  shareImageAltCrystal: "Didelis kristalas ant marmurinio pjedestalo su komandos herbu.",
  tableImageAlt: "„Teams“ ekranas: kairėje — iždas, prašymai ir nariai, viduryje — kristalas, o dešinėje — komandos pokalbis.",
  tableImageAltFirst: "„Teams“ ekranas: kairėje — iždas, prašymai ir nariai, viduryje — komandos herbas, o dešinėje — komandos pokalbis.",
  tableImageCaption: "„Teams“ ekranas: iždas ir nariai, kristalas ir pokalbis.",
  tableImageCaptionFirst: "„Teams“ ekranas: iždas ir nariai, herbas ir pokalbis."
} as const satisfies TeamsPageMessages;
