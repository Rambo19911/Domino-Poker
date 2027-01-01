"use client";

import { avatarUrl, sizedAvatar } from "../auth/avatarUrl";
import type { NoticeQueue } from "./NoticeQueue";
import { isTalkOnScreen } from "./talkOnScreen";
import { sayLetter, sayMany } from "./teamWords";
import { isLoaded, useNewsSource, type Hearer } from "./useNewsSource";

/** How wide the face of who has written stands beside the words. */
export const FACE_WIDTH = 40;

/** Puts into the queue who has written the player a letter, but for the letters that are read on this page. */
export function useLetterNotices(queue: NoticeQueue, { locale }: Hearer): void {
  useNewsSource(queue, (message) => {
    if (message.type !== "SOCIAL_LETTER" || !message.notice) return null;
    const { u, name, avatar } = message.thread.with;
    if (isTalkOnScreen(u)) return null;
    return async () => {
      const [{ teamNewsTexts }] = await Promise.all([import("../teams/newsTexts"), isLoaded(sizedAvatar(avatarUrl(avatar), FACE_WIDTH))]);
      const t = teamNewsTexts(locale);
      return { about: "letters", words: sayLetter(t, name), picture: { is: "face", of: avatar }, isOwn: false, many: sayMany(t) };
    };
  });
}
