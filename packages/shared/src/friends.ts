/** The numbers of friends and invitations that are not coins; those are `INVITE_COINS`. */
export const FRIENDS_CONFIG = {
  maxFriends: 100,
  /** The browser remembers for so long whose link somebody came by. */
  inviteDays: 30,
  /** An account can name who invited it only while it is younger than this. */
  claimHours: 24,
  /** An invited friend has played enough after so many finished games on so many UTC days. */
  inviteGames: 5,
  inviteDaysPlayed: 3,
  /** The inviter is paid for so many friends in so many days; the next one waits for a free place. */
  paidFriends: 10,
  paidDays: 30,
  /** With so many invited friends who have played enough the inviter gets a title, a frame and a trophy. */
  hostSteps: { title: 3, frame: 10, trophy: 25 }
} as const;
