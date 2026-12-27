import type { ParcelsMessages } from "./types";

export const pl = {
  openReward: "Otwórz swoją nagrodę: {what}",
  dailyTask: "Zadanie dzienne",
  dailyTasks: {
    one: "{count} zadanie dzienne",
    few: "{count} zadania dzienne",
    many: "{count} zadań dziennych",
    other: "{count} zadań dziennych"
  },
  weeklyTask: "Zadanie tygodniowe",
  bossTask: "Wygrana w Boss Arena",
  later: "Później",
  purseFull: "Twoja sakiewka jest pełna. Nagroda na Ciebie poczeka.",
  newTitle: "Nowy tytuł",
  newFrame: "Nowa ramka",
  newTrophy: "Nowe trofeum",
  newEmblem: "Nowy emblemat stołu",
  invitedBy: "Zaproszenie od gracza {name}",
  fiveGames: "Pierwsze pięć gier za Tobą",
  crystalLevel: "Wasz kryształ osiągnął poziom {level}",
  whileMember: "Twoje, dopóki jesteś w drużynie {team}"
} as const satisfies ParcelsMessages;
