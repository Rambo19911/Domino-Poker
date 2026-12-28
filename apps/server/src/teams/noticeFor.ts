import type { social } from "@domino-poker/shared";

import type { ToldLine } from "../storage/TeamChatStore.js";
import type { Hearer } from "../storage/TeamStore.js";

type Reader = Pick<Hearer, "userId" | "isLeader">;
type Shown = (told: ToldLine, reader: Reader) => boolean;

/** Also whom it is about: who was let in or removed did not do that themself. */
const everybody: Shown = () => true;
const nobody: Shown = () => false;
const others: Shown = ({ authorId }, { userId }) => authorId !== userId;

/** Whose coins they are, or would have been; not a leader who has paid or answered themself. */
const whoAsked: Shown = ({ authorId, byId }, { userId }) => authorId === userId && byId !== userId;

const SHOWN: Readonly<Record<social.TeamLineKind, Shown>> = {
  text: others,
  invested: everybody,
  level: everybody,
  joined: everybody,
  left: everybody,
  removed: everybody,
  leader: everybody,
  request: (told, reader) => reader.isLeader && others(told, reader),
  granted: (told, reader) => "by" in told.line && told.line.by !== null && whoAsked(told, reader),
  declined: whoAsked,
  gaveEach: ({ byId }, { userId }) => byId !== userId,
  // Whoever ended the team or saved it knows that.
  disband: others,
  kept: others,
  created: nobody,
  deposit: nobody,
  renamed: nobody,
  unknown: nobody
};

/**
 * Whether a member is shown a notice of a new line, on whatever screen they are. It is decided here and nowhere else: a page
 * shows what it is told to show. What nobody is shown can still be read in the chat, and counts as unread.
 */
export const noticeFor = (told: ToldLine, reader: Reader): boolean => SHOWN[told.line.kind](told, reader);
