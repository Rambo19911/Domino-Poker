import type { ParcelsMessages } from "./types";

export const lv = {
  openReward: "Atver savu balvu: {what}",
  dailyTask: "Dienas uzdevums",
  weeklyTask: "Nedēļas uzdevums",
  bossTask: "Uzvara Boss Arena",
  later: "Vēlāk",
  purseFull: "Tavs maks ir pilns. Balva tevi pagaidīs.",
  newTitle: "Jauns tituls",
  newFrame: "Jauns rāmis",
  newTrophy: "Jauna trofeja",
  newEmblem: "Jauna galda emblēma",
  invitedBy: "{name} tevi uzaicināja",
  fiveGames: "Tu nospēlēji pirmās piecas spēles",
  crystalLevel: "Jūsu kristāls sasniedza {level}. līmeni",
  whileMember: "Pieder tev, kamēr esi komandā {team}",

  leagueWeek: "Nedēļas līga, {level}. līmenis: {done} no {days} dienām"
} as const satisfies ParcelsMessages;
