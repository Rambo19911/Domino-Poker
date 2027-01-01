"use client";

import type { PublicKey, social } from "@domino-poker/shared";
import { useEffect, useRef } from "react";

import type { Locale } from "../i18n";
import { useSocialNews } from "../social/useSocial";
import type { News, NoticeQueue, Source } from "./NoticeQueue";

export interface Hearer {
  readonly token: string;
  readonly me: PublicKey;
  readonly locale: Locale;
}

/** For so long a notice waits for its picture: in the 1.5 s it is on the screen, that would come too late. */
const PICTURE_MS = 1_000;

/** Finds the words and the picture; `null`: there is nothing to tell after all. */
export type MakeNews = () => Promise<News | null>;

/**
 * Puts into the queue what `tell` makes of the messages of the social line, one after another as they came, for as long as
 * the component is there. `null`: the message is no news.
 */
export function useNewsSource(queue: NoticeQueue, tell: (message: social.ServerMessage) => MakeNews | null): void {
  const source = useRef<Source>(undefined);
  const before = useRef<Promise<unknown>>(Promise.resolve());
  useEffect(() => {
    const mine = queue.source();
    source.current = mine;
    return mine.end;
  }, [queue]);
  useSocialNews((message) => {
    const make = tell(message);
    if (make === null) return;
    const by = source.current;
    // Without a connection nothing is told: the dots do it once it is back.
    before.current = before.current.then(make).then((news) => news && by?.add(news)).catch(() => undefined);
  });
}

export const isLoaded = (address: string): Promise<unknown> =>
  Promise.race([Object.assign(new Image(), { src: address }).decode().catch(() => undefined), new Promise((resolve) => setTimeout(resolve, PICTURE_MS))]);
