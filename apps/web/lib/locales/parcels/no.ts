import type { ParcelsMessages } from "./types";

export const no = {
  openReward: "Åpne belønningen din: {what}",
  dailyTask: "Daglig oppgave",
  dailyTasks: {
    one: "{count} daglig oppgave",
    other: "{count} daglige oppgaver"
  },
  weeklyTask: "Ukentlig oppgave",
  bossTask: "Vunnet i Boss Arena",
  later: "Senere",
  purseFull: "Pengepungen din er full. Belønningen venter på deg.",
  newTitle: "Ny tittel",
  newFrame: "Ny ramme",
  newTrophy: "Nytt trofé",
  newEmblem: "Nytt bordemblem",
  invitedBy: "{name} inviterte deg",
  fiveGames: "Du har spilt dine fem første partier",
  crystalLevel: "Krystallen deres nådde nivå {level}",
  whileMember: "Tilhører deg så lenge du er i {team}"
} as const satisfies ParcelsMessages;
