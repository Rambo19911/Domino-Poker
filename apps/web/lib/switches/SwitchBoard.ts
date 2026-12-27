import { SWITCH_KEYS, type SwitchKey } from "@domino-poker/shared";

import { Kept } from "../social/Kept";

/** Which parts of the game are on, as far as the page knows. The same object until something changes. */
export interface Switches {
  /**
   * Whether the server has answered, or will not. A button that needs a part is drawn only then; before that at most
   * its place is kept: a button that goes away again under the pointer is worse than one that comes a moment late.
   */
  readonly isSettled: boolean;
  /** On until the server says otherwise, so a page without its server has every part. The server refuses what is off by itself. */
  readonly isOn: (key: SwitchKey) => boolean;
}

export const ALL_ON: Switches = { isSettled: true, isOn: () => true };

/**
 * An answer so old is asked for again when somebody comes back to the page: a tab stays open for days, and a guest
 * has no line that tells of a change. A page looked at all the while is left alone.
 */
const OLD_MS = 10 * 60_000;

/** The one place where a page keeps what is off: whoever wants to know reads it here, and nobody asks the server beside it. */
export class SwitchBoard extends Kept<Switches> {
  private off: readonly SwitchKey[] = [];
  /** Questions and news are numbered as they begin. `shown`: the number of what the page goes by. */
  private last = 0;
  private shown = 0;
  /** When the server was asked last; as if never, if it did not answer. */
  private askedAt = -Infinity;

  /** `fetchOff` gives every part that is off, also those this page does not know; `null`: no answer. It does not throw. */
  constructor(private readonly fetchOff: () => Promise<readonly string[] | null>) {
    super({ isSettled: false, isOn: () => true });
  }

  /** The server says by itself what is off now. An answer still on its way may be older. */
  told(off: readonly string[]): void {
    this.take(++this.last, off);
  }

  /** Asks the server. When answers cross, that to the last question counts. */
  async ask(): Promise<void> {
    const turn = ++this.last;
    this.askedAt = Date.now();
    const off = await this.fetchOff();
    if (off !== null) this.take(turn, off);
    else if (turn === this.last) this.goWithout();
  }

  /** Asks only if there is no answer yet, or an old one, and none is on its way. */
  readonly askIfOld = (): void => {
    if (Date.now() - this.askedAt >= OLD_MS) void this.ask();
  };

  private goWithout(): void {
    this.askedAt = -Infinity;
    if (!this.get().isSettled) this.show([]);
  }

  private take(turn: number, off: readonly string[]): void {
    if (turn < this.shown) return;
    this.shown = turn;
    this.show(SWITCH_KEYS.filter((key) => off.includes(key)));
  }

  private show(off: readonly SwitchKey[]): void {
    if (this.get().isSettled && off.join() === this.off.join()) return;
    this.off = off;
    this.become({ isSettled: true, isOn: (key) => !off.includes(key) });
  }
}
