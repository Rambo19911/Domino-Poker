import { SWITCH_KEYS, SWITCHES, type SwitchKey } from "@domino-poker/shared";

import { failureKind } from "../cup/failureKind.js";
import { startWakeLoop, type WakeLoop } from "../cup/wakeLoop.js";
import type { SwitchChange, SwitchStore } from "../storage/SwitchStore.js";
import type { Clock } from "../timers/TurnTimerScheduler.js";

/** So soon a change is noticed that another process made, or a hand in the database. */
const READ_EVERY_MS = 15_000;

export interface SwitchServiceOptions {
  readonly store: Pick<SwitchStore, "list" | "set">;
  /** What this server can not do as it is set up: off here, whatever the admin turns. */
  readonly missing?: readonly SwitchKey[];
  readonly clock: Clock;
  readonly log: (line: string) => void;
}

/** A switch as the admin sees it. */
export interface SwitchView {
  readonly key: SwitchKey;
  readonly on: boolean;
  /** What players see when it is off. */
  readonly whenOff: string;
  /** `null`: it was never switched. */
  readonly lastChange: Pick<SwitchChange, "reason" | "changedBy" | "changedAt"> | null;
}

/**
 * Which parts of the game are on. The database keeps it and the server answers from memory, so anybody may ask as
 * often as they like. The server does not start before it knows.
 */
export class SwitchService {
  private changes: ReadonlyMap<SwitchKey, SwitchChange> = new Map();
  private readonly listeners: ((off: readonly SwitchKey[]) => void)[] = [];
  private last: Promise<unknown> = Promise.resolve();
  private loop: WakeLoop | undefined;

  constructor(private readonly options: SwitchServiceOptions) {}

  async start(): Promise<void> {
    await this.read();
    this.loop = startWakeLoop(() => this.readAgain(), READ_EVERY_MS, "switches");
  }

  /** Resolves when the reading under way is done: the database may be closed then. */
  async stop(): Promise<void> {
    await this.loop?.stop();
  }

  isOn(key: SwitchKey): boolean {
    return !this.options.missing?.includes(key) && (this.changes.get(key)?.on ?? true);
  }

  off(): readonly SwitchKey[] {
    return SWITCH_KEYS.filter((key) => !this.isOn(key));
  }

  view(): readonly SwitchView[] {
    return SWITCH_KEYS.map((key) => {
      const change = this.changes.get(key);
      const lastChange = change === undefined ? null : { reason: change.reason, changedBy: change.changedBy, changedAt: change.changedAt };
      return { key, on: this.isOn(key), whenOff: SWITCHES[key], lastChange };
    });
  }

  /** `listener` hears what is off now, whenever that changes, whichever server the change was made on. */
  onChange(listener: (off: readonly SwitchKey[]) => void): void {
    this.listeners.push(listener);
  }

  /** Kept with its entry in the audit log first, and only then in force. */
  set(key: SwitchKey, on: boolean, reason: string, admin: { readonly ip?: string | undefined }): Promise<void> {
    return this.inTurn(async () => {
      const change: SwitchChange = { key, on, reason, changedBy: "admin", changedAt: this.options.clock() };
      await this.options.store.set(change, admin.ip);
      this.take([...this.changes.values(), change]);
    });
  }

  private read(): Promise<void> {
    return this.inTurn(async () => this.take(await this.options.store.list()));
  }

  private async readAgain(): Promise<void> {
    try {
      await this.read();
    } catch (error) {
      this.options.log(`[switches] could not be read again (${failureKind(error)})`);
    }
  }

  /** One at a time: rows that were read before a change would otherwise come after it and undo it in memory. */
  private inTurn(work: () => Promise<void>): Promise<void> {
    const done = this.last.then(work);
    this.last = done.catch(() => undefined);
    return done;
  }

  /** Of two changes of one switch the later in the list counts. */
  private take(changes: readonly SwitchChange[]): void {
    const before = this.off();
    this.changes = new Map(changes.map((change) => [change.key, change]));
    const off = this.off();
    if (off.join() !== before.join()) {
      this.listeners.forEach((listener) => this.tell(listener, off));
    }
  }

  /** The change stands whoever fails to hear of it. */
  private tell(listener: (off: readonly SwitchKey[]) => void, off: readonly SwitchKey[]): void {
    try {
      listener(off);
    } catch (error) {
      this.options.log(`[switches] somebody was not told of a change (${failureKind(error)})`);
    }
  }
}
