"use client";

import type { PublicKey, social } from "@domino-poker/shared";
import { useEffect, useRef } from "react";

import { seenAt } from "../effects/coinFlight";
import { usePageSeen } from "../notices/usePageSeen";
import type { ChatNow, ChatOfTeam } from "./chatOfTeam";
import { newLeaderIn, readWithOwn, type NewLeader } from "./crown";
import { isOwnLine } from "./lines";

/**
 * Tells of a new leader when the reader sees the line with it, or at once when it is about themself: once for each reader,
 * for what was read is not new to them the next time, on whatever device. Gives back what hears how far they have read.
 */
export function useNewLeader(chat: Pick<ChatOfTeam, "read">, { lines, readSeq }: ChatNow, me: PublicKey | undefined, tell: ((leader: NewLeader) => void) | undefined): (seq: number) => void {
  /** The last line the reader has seen since the page is there, and the last one that was told of. */
  const [read, told] = [useRef(0), useRef(0)];
  const isPageSeen = usePageSeen();
  const onRead = (seq: number): void => {
    chat.read(seq);
    read.current = Math.max(read.current, seq);
  };
  const look = (): void => {
    if (tell === undefined || lines === null || !isPageSeen) return;
    const seen = Math.max(read.current, readSeq);
    const known = Math.max(told.current, readSeq);
    const leader = newLeaderIn(lines, (line) => line.seq > known && (line.seq <= seen || isBefore(line, me)));
    if (leader !== null) {
      told.current = leader.seq;
      tell(leader);
    }
    // The server does not count a line of one's own as unread, so nothing else says that it was read.
    const upTo = readWithOwn(lines, seen, me);
    if (upTo > seen) onRead(upTo);
  };
  const latest = useRef(look);
  useEffect(() => {
    latest.current = look;
  });
  useEffect(() => latest.current(), [lines, isPageSeen]);
  return (seq) => {
    onRead(seq);
    latest.current();
  };
}

/** It is about the reader, or they have it before their eyes. */
const isBefore = (line: social.TeamLine, me: PublicKey | undefined): boolean => isOwnLine(line, me) || seenAt(document.querySelector(`.tmChat [data-seq="${line.seq}"]`)) !== null;
