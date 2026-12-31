/**
 * The parts of the game an admin can switch off while it runs, each with what players see then: the panel's words.
 * A line comes with the part it is for. A key stands in databases and goes to pages of other releases: once given
 * out it is never renamed.
 */
export const SWITCHES = {
  social: "Nobody sees who is online and no news of friends comes; the friends themselves stay in the list",
  inviteBonus: "Whoever is invited becomes a friend at once; the coins for it come when this is on again",
  teams: "Nobody can do anything in Teams, and the way there is gone from the lobby; what the teams have stays, and one that is disbanded still closes on its day and shares its bank",
  teamPayouts: "No coins leave the bank of a team: its leader can neither give any nor remove a member, and a team that is disbanded waits; deposits and requests go on",
  privateTranslate: "The sign that translates a message is gone from the chat of a team and from letters; the chats of the lobby and of the tables keep theirs",
  crystal: "Nobody can put coins into the crystal of a team, and it pays nothing into the bank; the crystal stays as it is, and what it owes for these days comes when this is on again; a team that is disbanded waits for it",
  crystalEye: "No new game is played with Crystal Eye; a game that has begun with it keeps it to its end",
  league: "Nobody can begin the day's game of the weekly league; one that has begun can be finished, weeks are still closed and their prizes given, and nobody goes down for a week in which this was off",
  analyst: "Nothing changes for them: their own browser looks over their games as always; the games of this week wait for the server's verdict until this is on again",
  puzzles: "The tab Puzzles is gone from Daily Rewards, and no puzzle can be answered; what was answered stays, and a day that passes meanwhile is lost",
  letters: "Nobody can write a letter to anybody or read one; what was written stays, and whoever sits at a table with others meanwhile has not met them for it"
} as const;

export type SwitchKey = keyof typeof SWITCHES;
export const SWITCH_KEYS = Object.keys(SWITCHES) as readonly SwitchKey[];
