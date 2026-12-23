import { cup, type ChatMessage, type CupTableChatErrorCode } from "@domino-poker/shared";

import { LobbyChat } from "./LobbyChat.js";
import type { SaidTexts } from "./SaidTexts.js";
import type { Clock } from "../timers/TurnTimerScheduler.js";

/**
 * The chat of one table: the lobby's own `LobbyChat`, one instance for the
 * table, under the cup tables' numbers (`cup.CUP_TABLE_AUDIENCE.chat`). The class
 * keeps the lines, cuts and measures the text, masks blocked words and holds
 * each author to their turn. What is added here is what a table needs and the
 * lobby does not: who wrote each line and in what role, and a limit on the
 * whole table. It lives as long as its table and nothing of it is stored.
 *
 * `Author` is how the game's own messages name who wrote a line.
 */

/** A line as it is sent. */
export type LineBy<Author> = Omit<cup.TableChatMessage, "author"> & { readonly author: Author };

export type ChatPosted<Author> =
  | { readonly ok: true; readonly message: LineBy<Author> }
  | { readonly ok: false; readonly code: CupTableChatErrorCode };

const SECOND_MS = 1_000;

/** A line of the lobby's chat as a line of a table's: with its author, who the lobby's line does not hold. */
const lineOf = <Author>(line: ChatMessage, author: Author): LineBy<Author> => ({
  id: line.id,
  at: line.serverNow,
  text: line.text,
  author
});

export class TableChat<Author extends { readonly name: string }> {
  private readonly chat: LobbyChat;
  /**
   * Who wrote each line. Keyed by the chat's own line, and weakly: when the
   * chat drops a line from its history, the author goes with it, and there is
   * no second list to keep in step.
   */
  private readonly authors = new WeakMap<ChatMessage, Author>();

  /** `filterText` masks blocked words, and `said` remembers the lines: what the lobby's chat is given, or none. */
  constructor(
    private readonly clock: Clock,
    filterText: ((text: string) => string) | undefined,
    said?: SaidTexts
  ) {
    const { maxLength, authorIntervalMs, historySize } = cup.CUP_TABLE_AUDIENCE.chat;
    this.chat = new LobbyChat({
      clock,
      historyLimit: historySize,
      maxLength,
      // One line, and the next when a whole interval has passed: no burst.
      burstCapacity: 1,
      refillMs: authorIntervalMs,
      ...(filterText !== undefined ? { filterText } : {}),
      said
    });
  }

  /**
   * A line from `author`, whose turn it takes by `account`: that one stays here and is in
   * no line. The table's limit is asked first, so a line refused
   * because the table is busy is not counted as its author's line.
   */
  post(account: string, author: Author, text: string): ChatPosted<Author> {
    if (this.isBusy()) {
      return { ok: false, code: "CUP_TABLE_CHAT_BUSY" };
    }
    // The turn is the account's, whatever connection it writes from.
    const result = this.chat.submit(account, author.name, text);
    if (!result.ok) {
      return { ok: false, code: result.code === "RATE_LIMITED" ? "CUP_TABLE_CHAT_RATE_LIMITED" : "CUP_TABLE_CHAT_BAD_TEXT" };
    }
    this.authors.set(result.message, author);
    return { ok: true, message: lineOf(result.message, author) };
  }

  /** The lines the chat holds, oldest first, each as it was sent when it was written. */
  history(): LineBy<Author>[] {
    // Every line the chat holds was written through `post`, which named its author.
    return this.chat.history().map((line) => lineOf(line, this.authors.get(line)!));
  }

  /** Whether the table has taken all the lines it takes in a second: the latest of them are in the chat's own history. */
  private isBusy(): boolean {
    const oldestOfTheSecond = this.chat.history().at(-cup.CUP_TABLE_AUDIENCE.chat.tableMessagesPerSecond);
    return oldestOfTheSecond !== undefined && this.clock() - oldestOfTheSecond.serverNow < SECOND_MS;
  }
}
