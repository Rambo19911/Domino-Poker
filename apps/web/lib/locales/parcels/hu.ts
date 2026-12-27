import type { ParcelsMessages } from "./types";

export const hu = {
  openReward: "Nyisd ki a jutalmad: {what}",
  dailyTask: "Napi feladat",
  dailyTasks: {
    one: "{count} napi feladat",
    other: "{count} napi feladat"
  },
  weeklyTask: "Heti feladat",
  bossTask: "A Boss Arenában nyerted",
  later: "Később",
  purseFull: "Megtelt az erszényed. Ez itt megvár.",
  newTitle: "Új titulus",
  newFrame: "Új keret",
  newTrophy: "Új trófea",
  newEmblem: "Új asztalembléma",
  invitedBy: "{name} hívott meg",
  fiveGames: "Lejátszottad az első öt játszmádat",
  crystalLevel: "A kristályotok {level}. szintre lépett",
  whileMember: "A tiéd, amíg a(z) {team} tagja vagy"
} as const satisfies ParcelsMessages;
