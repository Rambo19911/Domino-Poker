import type { ExtensionLink } from "../net/GatewayExtension.js";
import type { Profile } from "./classicView.js";
import type { Player, PlayerId } from "./room.js";

/**
 * Who hears what (design 05, "Reāllaiks"; 07, "Atgriešanās pie galda"): the
 * connections of each person, the room each connection views, and the
 * connections that listen to the room list. A person may have several, so a
 * second tab takes over from the first. Which of them may be told of a room,
 * and so whether its person is there, is `ClassicRooms`' to say.
 */

/** Whoever a connection is, as Classic knows them. */
export interface Person {
  readonly player: Player;
  readonly profile: Profile;
  /** For J19: MP rooms know a client by it. */
  readonly clientId: string;
  readonly userId: string | undefined;
}

/** What others are shown for a person that the connection itself does not say. */
export type ShownOf = Omit<Profile, "name" | "publicKey">;

/**
 * An account is its id; a guest is known by its client, never as an account:
 * a client picks its own id, so a guest that names an account's id as its
 * client is still `guest:<that id>`.
 */
export function personOf(link: ExtensionLink, shown: ShownOf): Person {
  const player: Player = link.userId === undefined ? { id: `guest:${link.clientId}`, registered: false } : { id: link.userId, registered: true };
  return { player, profile: { name: link.displayId, publicKey: link.publicKey ?? null, ...shown }, clientId: link.clientId, userId: link.userId };
}

export class ClassicAudience {
  private readonly persons = new Map<ExtensionLink, Person>();
  private readonly byPlayer = new Map<PlayerId, Set<ExtensionLink>>();
  private readonly viewing = new Map<ExtensionLink, string>();
  private readonly viewers = new Map<string, Set<ExtensionLink>>();
  private readonly listening = new Set<ExtensionLink>();

  /** The connection is this person's. Said again when what they are shown as changes. */
  join(link: ExtensionLink, person: Person): void {
    this.persons.set(link, person);
    const links = this.byPlayer.get(person.player.id) ?? new Set();
    links.add(link);
    this.byPlayer.set(person.player.id, links);
  }

  /** The connection is gone. Its person, if it was their last connection; else `undefined`. */
  leave(link: ExtensionLink): Person | undefined {
    const person = this.personAt(link);
    this.unview(link);
    this.listening.delete(link);
    this.persons.delete(link);
    const links = this.byPlayer.get(person.player.id) ?? new Set();
    links.delete(link);
    if (links.size > 0) {
      return undefined;
    }
    this.byPlayer.delete(person.player.id);
    return person;
  }

  /** The gateway hands a connection over before it passes on any frame of it, so every connection asked about here has joined. */
  personAt(link: ExtensionLink): Person {
    const person = this.find(link);
    if (person === undefined) {
      throw new Error("[classic] a connection the gateway never handed over");
    }
    return person;
  }

  /** For what was asked a while ago: the connection may be gone by now. */
  find(link: ExtensionLink): Person | undefined {
    return this.persons.get(link);
  }

  /** Who asked something a while ago, as they are now: on that connection, or, once it is gone, on the one they opened last. */
  latest(link: ExtensionLink, asked: Person): Person {
    const now = this.find(link) ?? this.linksOf(asked.player.id).map((other) => this.personAt(other)).at(-1);
    return now ?? asked;
  }

  linksOf(playerId: PlayerId): readonly ExtensionLink[] {
    return [...(this.byPlayer.get(playerId) ?? [])];
  }

  /** The connection views this room, and no longer the one it viewed. */
  view(link: ExtensionLink, roomId: string): void {
    this.unview(link);
    this.viewing.set(link, roomId);
    const links = this.viewers.get(roomId) ?? new Set();
    links.add(link);
    this.viewers.set(roomId, links);
  }

  unview(link: ExtensionLink): void {
    const roomId = this.viewing.get(link);
    if (roomId === undefined) {
      return;
    }
    this.viewing.delete(link);
    const links = this.viewers.get(roomId);
    links?.delete(link);
    if (links?.size === 0) {
      this.viewers.delete(roomId);
    }
  }

  /** The room the connection views, if any. */
  viewingAt(link: ExtensionLink): string | undefined {
    return this.viewing.get(link);
  }

  viewersOf(roomId: string): readonly ExtensionLink[] {
    return [...(this.viewers.get(roomId) ?? [])];
  }

  listen(link: ExtensionLink): void {
    this.listening.add(link);
  }

  unlisten(link: ExtensionLink): void {
    this.listening.delete(link);
  }

  listeners(): readonly ExtensionLink[] {
    return [...this.listening];
  }
}
