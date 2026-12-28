import { performance } from "node:perf_hooks";

import type { PublicKey, social } from "@domino-poker/shared";

import { WhoIsHere } from "./whoIsHere.js";
import { Wire, type Who } from "./Wire.js";

/** So often the page asks whether its line still lives. */
const PING_MS = 30_000;
/** What the lobby asks for each time the line is there again: news of these may have been missed. */
const ASKED_ANEW = ["/switches", "/parcels"];

/** The lobby of somebody signed in, as far as the social line goes. */
export class SocialPage {
  wire: Wire | undefined;
  readonly people = new WhoIsHere();
  /** From its coming to its first news, and until it has all it asked for then. */
  firstNewsMs: number | undefined;
  answeredMs: number | undefined;

  constructor(
    private readonly who: Who,
    private readonly friends: readonly PublicKey[]
  ) {}

  open(): void {
    const opened = performance.now();
    this.wire = new Wire(this.who, "/ws/social", PING_MS, (frame) => {
      this.people.take(frame as social.ServerMessage);
      if (frame.type !== "SOCIAL_STATE") return;
      this.firstNewsMs = performance.now() - opened;
      void Promise.all(ASKED_ANEW.map((path) => this.ask(path))).then((answers) => {
        if (answers.every(Boolean)) this.answeredMs = performance.now() - opened;
      });
    });
  }

  /** As when the network is gone. */
  cut(): void {
    this.wire?.cut();
    this.firstNewsMs = undefined;
    this.answeredMs = undefined;
  }

  /** Whether it is as the page of somebody all of whose friends are here should be. */
  isWhole(): boolean {
    return this.answeredMs !== undefined && this.people.knows(this.friends);
  }

  private ask(path: string): Promise<boolean> {
    const headers = { authorization: `Bearer ${this.who.token}`, "x-forwarded-for": this.who.address };
    return fetch(this.who.server + path, { headers }).then(async (response) => (await response.text()) !== "" && response.ok, () => false);
  }
}
