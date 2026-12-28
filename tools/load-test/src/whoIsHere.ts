import type { PublicKey, social } from "@domino-poker/shared";

/** What one page of the social line knows of its friends, kept as a player's page keeps it. */
export class WhoIsHere {
  /** Those who are online, and where they sit; `undefined` until the first message. */
  private people: Map<PublicKey, social.Place | null> | undefined;

  take(message: social.ServerMessage): void {
    if (message.type === "SOCIAL_STATE") {
      this.people = new Map();
      this.change(message.online);
    } else if (message.type === "SOCIAL_PRESENCE") {
      this.change(message.changes);
    }
  }

  /** Whether exactly these are here, as far as the page knows. */
  knows(friends: readonly PublicKey[]): boolean {
    return this.people?.size === friends.length && friends.every((friend) => this.people!.has(friend));
  }

  /** How many of them sit at a table. */
  atTables(): number {
    return [...(this.people?.values() ?? [])].filter((place) => place !== null).length;
  }

  private change(changes: readonly social.PersonState[]): void {
    for (const one of changes) {
      if (one.online) this.people?.set(one.u, one.place);
      else this.people?.delete(one.u);
    }
  }
}
