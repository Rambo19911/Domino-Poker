import { social } from "@domino-poker/shared";

import type { SharedConnection } from "../live/sharedConnection";
import { Kept } from "./Kept";
import { afterMessage, type SocialState } from "./socialState";

/** A page hidden for so long lets the line go: its player has left it open and gone. */
const HIDDEN_MS = 10 * 60_000;

/**
 * The page's side of the social line: keeps it while an account is signed in, and holds what it tells.
 *
 * What is known stays while a lost line is coming back, for the server then tells everything anew. Once the line
 * is let go, or the server has ended it for good, nothing is known: old news would look like today's.
 */
export class SocialLine extends Kept<SocialState | null> {
  private readonly hearers = new Set<(message: social.ServerMessage) => void>();

  constructor(private readonly connection: SharedConnection) {
    super(null);
    connection.onSocialFrame((frame) => this.receive(frame));
    connection.onLink((link) => {
      if (link === "idle" || link === "stopped") this.become(null);
    });
  }

  /** `hear` gets every message this page understands, until the returned function is called. */
  onNews(hear: (message: social.ServerMessage) => void): () => void {
    this.hearers.add(hear);
    return () => void this.hearers.delete(hear);
  }

  /** `hear` is told when the server has ended the line for good, until the returned function is called. The line does not say why. */
  onEnd(hear: () => void): () => void {
    return this.connection.onLink((link) => {
      if (link === "stopped") hear();
    });
  }

  /** Keeps the line for the account of `token` until the returned function is called. */
  keepFor(token: string): () => void {
    this.connection.setAuthToken(token);
    const hold = (): (() => void) => this.connection.hold("social");
    let release: (() => void) | undefined = hold();
    let leaving: ReturnType<typeof setTimeout> | undefined;

    const leave = (): void => {
      // One the server has ended for good stays held: to take it anew would be another try.
      if (this.connection.link() === "stopped") return;
      release?.();
      release = undefined;
    };
    const look = (): void => {
      clearTimeout(leaving);
      if (document.visibilityState === "hidden") leaving = setTimeout(leave, HIDDEN_MS);
      else release ??= hold();
    };
    look();
    document.addEventListener("visibilitychange", look);
    // A page the browser brings back from its history does not always say that it is seen again.
    window.addEventListener("pageshow", look);
    return () => {
      document.removeEventListener("visibilitychange", look);
      window.removeEventListener("pageshow", look);
      clearTimeout(leaving);
      release?.();
    };
  }

  private receive(frame: unknown): void {
    const message = social.readServerMessage(frame);
    if (message === null) return;
    this.become(afterMessage(this.get(), message));
    this.hearers.forEach((hear) => hear(message));
  }
}
