/**
 * A cup table's audience: the connections that watch it, and what anyone at
 * the table, seated or watching, may say in its chat. The numbers of both live
 * here and nowhere else: the server enforces them and a client shows them.
 */
export interface CupTableAudience {
  /**
   * Connections that may watch one table at the same time. The final is opened
   * without this limit.
   */
  readonly maxWatchers: number;
  readonly chat: {
    /** Longest line, in characters, once the blanks around it are cut. */
    readonly maxLength: number;
    /**
     * One author, one line in this long: a seat as much as a watcher. A player
     * whose move clock runs has no time to write more, and one rule is one
     * thing to show on a screen.
     */
    readonly authorIntervalMs: number;
    /** Lines a whole table takes in any one second; the rest are refused, so a full final cannot flood its screens. */
    readonly tableMessagesPerSecond: number;
    /**
     * The latest lines a connection is sent as it joins: about two screens of a
     * chat panel, and at its largest of the size of a few table messages.
     */
    readonly historySize: number;
  };
}

export const CUP_TABLE_AUDIENCE: CupTableAudience = Object.freeze({
  maxWatchers: 200,
  chat: Object.freeze({ maxLength: 200, authorIntervalMs: 3_000, tableMessagesPerSecond: 5, historySize: 30 })
});
