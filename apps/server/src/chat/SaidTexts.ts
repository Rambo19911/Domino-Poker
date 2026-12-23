/**
 * What was said in any of the server's chats: the lobby's and every table's. The translation
 * route translates nothing else, so it is no open translator at the game's cost. One for the
 * server; every chat adds each line to it as the line is shown.
 */

/** Many times what the chats keep in their histories: a screen still shows lines that a history has dropped. */
const LIMIT = 5_000;

export class SaidTexts {
  private readonly texts = new Set<string>();

  constructor(private readonly limit = LIMIT) {}

  add(text: string): void {
    this.texts.delete(text); // said again: the newest once more
    this.texts.add(text);
    if (this.texts.size > this.limit) {
      this.texts.delete(this.texts.values().next().value as string);
    }
  }

  has(text: string): boolean {
    return this.texts.has(text);
  }
}
