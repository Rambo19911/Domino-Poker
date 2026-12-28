/**
 * The numbers of Teams that are not coins, for the server, the page and the rules alike.
 * Several of them are the same number today and mean different things.
 */
export const TEAM_CONFIG = {
  /** The leader counted. */
  maxMembers: 10,
  /** Characters of a name, and letters of the tag beside it. */
  nameLength: { min: 3, max: 20 },
  tagLength: { min: 2, max: 4 },
  /** Who left by themselves waits so long before joining another team. */
  rejoinDays: 7,
  /** From the notice that a team is disbanded to its end. */
  disbandDays: 7,
  /** A request for coins ends after so long without an answer. */
  requestDays: 7,
  /** Characters of the reason of a request. */
  reasonLength: 120,
  /** A member away for so long is marked; a leader is written to. */
  warnDays: 7,
  /** A leader away for so long is replaced, the list offers to remove a member, and a team in which all are away sleeps. */
  awayDays: 10,
  /** What an account needs before it can put coins into the bank or the crystal: its age, and finished games the server judged. */
  trustDays: 5,
  trustGames: 20,
  /** Characters of one message in the team's chat, and how many messages are kept for how long. */
  messageLength: 200,
  chatKept: 200,
  chatDays: 90,
  /** The table of teams shows only those with so many members. */
  rankedMembers: 3,
  /** Whoever looks for a team to join sees so many at most. */
  listedTeams: 50
} as const;
