import type { ParcelsMessages } from "./types";

export const fi = {
  openReward: "Avaa palkintosi: {what}",
  dailyTask: "Päivätehtävä",
  weeklyTask: "Viikkotehtävä",
  bossTask: "Voitettu Boss Arenalla",
  later: "Myöhemmin",
  purseFull: "Kukkarosi on täynnä. Tämä odottaa sinua.",
  newTitle: "Uusi arvonimi",
  newFrame: "Uusi kehys",
  newTrophy: "Uusi pokaali",
  newEmblem: "Uusi pöytätunnus",
  invitedBy: "{name} kutsui sinut",
  fiveGames: "Olet pelannut ensimmäiset viisi peliäsi",
  crystalLevel: "Kristallinne nousi tasolle {level}",
  whileMember: "Sinun niin kauan kuin olet joukkueessa {team}",

  leagueWeek: "Viikkoliiga, taso {level}: {done}/{days} päivää"
} as const satisfies ParcelsMessages;
