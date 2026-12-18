import { cup, type ChatMessage, type CupTableChatErrorCode } from "@domino-poker/shared";

import { LobbyChat } from "../chat/LobbyChat.js";
import type { Clock } from "../timers/TurnTimerScheduler.js";

/**
 * The chat of one cup table: the lobby's own `LobbyChat`, one instance for the
 * table, under the table's numbers (`cup.CUP_TABLE_AUDIENCE.chat`). The class
 * keeps the lines, cuts and measures the text, masks blocked words and holds
 * each author to their turn. What is added here is what a table needs and the
 * lobby does not: who wrote each line and in what role, and a limit on the
 * whole table. It lives as long as its table and nothing of it is stored.
 */

export type ChatPosted =
  | { readonly ok: true; readonly message: cup.TableChatMessage }
  | { readonly ok: false; readonly code: CupTableChatErrorCode };

const SECOND_MS = 1_000;

/** A line of the lobby's chat as a line of a table's: with its author, who the lobby's line does not hold. */
const lineOf = (line: ChatMessage, author: cup.TableChatAuthor): cup.TableChatMessage => ({
  id: line.id,
  at: line.serverNow,
  text: line.text,
  author
});

export class TableChat {
  private readonly chat: LobbyChat;
  /** Who wrote each line the chat still holds, by the line's id. */
  private readonly authors = new Map<string, cup.TableChatAuthor>();

  /** `filterText` masks blocked words: the function the lobby's chat is given, or none. */
  constructor(
    private readonly clock: Clock,
    filterText: ((text: string) => string) | undefined
  ) {
    const { maxLength, authorIntervalMs, historySize } = cup.CUP_TABLE_AUDIENCE.chat;
    this.chat = new LobbyChat({
      clock,
      historyLimit: historySize,
      maxLength,
      // One line, and the next when a whole interval has passed: no burst.
      burstCapacity: 1,
      refillMs: authorIntervalMs,
      ...(filterText !== undefined ? { filterText } : {})
    });
  }

  /**
   * A line from `author`. The table's limit is asked first, so a line refused
   * because the table is busy is not counted as its author's line.
   */
  post(author: cup.TableChatAuthor, text: string): ChatPosted {
    if (this.isBusy()) {
      return { ok: false, code: "CUP_TABLE_CHAT_BUSY" };
    }
    // The turn is the account's, whatever connection it writes from.
    const result = this.chat.submit(author.userId, author.name, text);
    if (!result.ok) {
      return { ok: false, code: result.code === "RATE_LIMITED" ? "CUP_TABLE_CHAT_RATE_LIMITED" : "CUP_TABLE_CHAT_BAD_TEXT" };
    }
    this.authors.set(result.message.id, author);
    // The chat dropped its oldest line if it was full; its author goes the same way.
    for (const oldest of this.authors.keys()) {
      if (this.authors.size <= cup.CUP_TABLE_AUDIENCE.chat.historySize) {
        break;
      }
      this.authors.delete(oldest);
    }
    return { ok: true, message: lineOf(result.message, author) };
  }

  /** The lines the chat holds, oldest first, each as it was sent when it was written. */
  history(): cup.TableChatMessage[] {
    // Every line the chat holds was written through `post`, which named its author.
    return this.chat.history().map((line) => lineOf(line, this.authors.get(line.id)!));
  }

  /** Whether the table has taken all the lines it takes in a second: the latest of them are in the chat's own history. */
  private isBusy(): boolean {
    const oldestOfTheSecond = this.chat.history().at(-cup.CUP_TABLE_AUDIENCE.chat.tableMessagesPerSecond);
    return oldestOfTheSecond !== undefined && this.clock() - oldestOfTheSecond.serverNow < SECOND_MS;
  }
}
