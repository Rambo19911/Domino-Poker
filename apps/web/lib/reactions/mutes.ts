import type { Player } from "../profile/player";
import { readLocalStorage, readSessionStorage, writeLocalStorage, writeSessionStorage } from "../safeStorage";

const PLAYERS_KEY = "domino-poker-muted-players";
const GUESTS_KEY = "domino-poker-muted-guests";
/** Those muted longest ago are let go. */
const KEPT = 500;

interface Muted {
  /** Public keys, the latest last. */
  readonly players: readonly string[];
  /** A guest is known by a name, and only as long as the room they sit in: `room`. */
  readonly guests: { readonly room: string; readonly names: readonly string[] };
}

/**
 * Whose reactions and gifts this browser does not show. Nobody else is told. A list of its own
 * and not the server's: it must also hold for a guest who mutes, and it is read for each bubble.
 */
class Mutes {
  /** Undefined until read. Kept here too, so that it holds where the browser keeps nothing. */
  private muted: Muted | undefined;
  private readonly listeners = new Set<() => void>();

  constructor() {
    if (typeof window === "undefined") return;
    window.addEventListener("storage", ({ key }) => {
      if (key === PLAYERS_KEY || key === null) this.change(undefined);
    });
  }

  readonly get = (): Muted => (this.muted ??= read());

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  has(player: Player, room: string): boolean {
    const { players, guests } = this.get();
    if (player.kind === "account") return players.includes(player.key);
    return player.kind === "guest" && guests.room === room && guests.names.includes(player.name);
  }

  set(player: Player, room: string, on: boolean): void {
    const { players, guests } = this.get();
    if (player.kind === "account") {
      const next = withOrWithout(players, player.key, on);
      writeLocalStorage(PLAYERS_KEY, JSON.stringify(next));
      this.change({ players: next, guests });
    } else if (player.kind === "guest") {
      const next = { room, names: withOrWithout(guests.room === room ? guests.names : [], player.name, on) };
      writeSessionStorage(GUESTS_KEY, JSON.stringify(next));
      this.change({ players, guests: next });
    }
  }

  private change(next: Muted | undefined): void {
    this.muted = next;
    for (const listener of this.listeners) listener();
  }
}

export const mutes = new Mutes();

function withOrWithout(names: readonly string[], name: string, on: boolean): readonly string[] {
  const others = names.filter((each) => each !== name);
  return on ? [...others, name].slice(-KEPT) : others;
}

function read(): Muted {
  const guests = parse(readSessionStorage(GUESTS_KEY)) as { readonly room?: unknown; readonly names?: unknown } | null;
  return {
    players: strings(parse(readLocalStorage(PLAYERS_KEY))),
    guests: { room: typeof guests?.room === "string" ? guests.room : "", names: strings(guests?.names) }
  };
}

function parse(kept: string | null): unknown {
  try {
    return kept === null ? null : JSON.parse(kept);
  } catch {
    return null;
  }
}

/** What the browser keeps is the reader's to change: only what can be a name is read. */
function strings(kept: unknown): readonly string[] {
  return Array.isArray(kept) ? kept.filter((each): each is string => typeof each === "string") : [];
}
