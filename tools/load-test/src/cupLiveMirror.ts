import { cup } from "@domino-poker/shared";

/**
 * One load client's copy of the cup's live topics, kept as a client would:
 * a snapshot replaces a topic, a delta is applied only to the version it is
 * from. A delta from any other version is a gap: the server sent something
 * the client cannot use, which must never happen.
 */
export class CupLiveMirror {
  gaps = 0;
  private readonly topics = new Map<string, { v: number; data: unknown }>();

  /** Takes one parsed frame. Whether it was a topic's. */
  take(frame: unknown): boolean {
    if (typeof frame !== "object" || frame === null || !("type" in frame)) {
      return false;
    }
    if (frame.type === "CUP_SNAPSHOT") {
      const { topic, v, data } = frame as cup.LiveSnapshotMessage;
      this.topics.set(topic, { v, data });
      return true;
    }
    if (frame.type === "CUP_DELTA") {
      const { topic, from, v, ops } = frame as cup.LiveDeltaMessage;
      const held = this.topics.get(topic);
      if (held?.v !== from) {
        this.gaps += 1;
        return true;
      }
      this.topics.set(topic, { v, data: cup.applyOps(held.data, ops) });
      return true;
    }
    return false;
  }

  held(topic: string): { v: number; data: unknown } | undefined {
    return this.topics.get(topic);
  }

  /** The stage being played, as the summary held says. */
  currentStage(): number | undefined {
    const summary = this.topics.get("summary")?.data as cup.SummaryTopic | undefined;
    return summary?.played?.current ?? undefined;
  }

  /** The versions held of these topics, for `CUP_SUBSCRIBE` `have`. */
  have(topics: readonly string[]): Record<string, number> {
    return Object.fromEntries(topics.flatMap((topic) => {
      const held = this.topics.get(topic);
      return held === undefined ? [] : [[topic, held.v]];
    }));
  }
}
