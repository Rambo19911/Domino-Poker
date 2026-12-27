/** The numbers of letters between players. */
export const LETTERS_CONFIG = {
  /** Characters of one letter. */
  letterLength: 500,
  keptDays: 90,
  /** Who sat at one table may write to each other for so long. */
  meetingHours: 24,
  /** First letters to strangers in a day. */
  strangersADay: 10,
  /** A report copies the last letters of the talk, and the copy is kept for so long after the report is closed. */
  reportedLetters: 20,
  reportKeptDays: 90
} as const;
