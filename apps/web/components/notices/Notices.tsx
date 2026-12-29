"use client";

import { useState, useSyncExternalStore } from "react";

import type { UseAuthUser } from "../../lib/auth/useAuthUser";
import type { Locale } from "../../lib/i18n";
import { NoticeQueue, type Notice, type Part } from "../../lib/notices/NoticeQueue";
import { noticesShown } from "../../lib/notices/shown";
import { usePageSeen } from "../../lib/notices/usePageSeen";
import { CREST_WIDTH, useTeamNotices, type Hearer } from "../../lib/notices/useTeamNotices";
import { CoinIcon } from "../CoinIcon";
import { Crest } from "../teams/LobbyCrest";
import { ReliefIcon } from "../ui/ReliefIcon";

export interface NoticesProps {
  readonly auth: Pick<UseAuthUser, "token" | "user">;
  readonly locale: Locale;
  /** The screen of Teams is open: there all of it is seen where it happens. */
  readonly isAtTeams: boolean;
}

/** What has just happened, said in a moment over any screen: always in one place and of one size, and never to be pressed. What came before the page is not told here, but by the dots of the lobby. */
export function Notices({ auth: { token, user }, locale, isAtTeams }: NoticesProps) {
  const isOn = noticesShown.use();
  if (!isOn || isAtTeams || token === null || user === null) return null;
  // Whoever signs in next begins with none.
  return <Told key={token} token={token} me={user.publicKey} locale={locale} />;
}

function Told(hearer: Hearer) {
  const [queue] = useState(() => new NoticeQueue());
  useTeamNotices(queue, hearer);
  const notice = useSyncExternalStore(queue.subscribe, queue.get, queue.get);
  const isSeen = usePageSeen();
  return (
    <>
      {/* Always on the page: a screen reader tells only what changes in a region it already knows. */}
      <p className="srOnly" role="status">
        {notice === null ? null : <span key={notice.nth}>{notice.words.map(textOf).join("")}</span>}
      </p>
      {notice !== null && isSeen ? <Bar key={notice.nth} notice={notice} onOver={queue.next} /> : null}
    </>
  );
}

const textOf = (part: Part): string => (typeof part === "string" ? part : part.text);

/** Over a `<dialog>` of the browser's own too (the review of a game), which no `z-index` reaches. An old browser has it under that. */
const liftOverAll = (bar: HTMLElement | null): void => bar?.showPopover?.();

/** How long it is there, notices.css says alone. */
function Bar({ notice: { words, crest }, onOver }: { readonly notice: Notice; readonly onOver: () => void }) {
  const isInside = words.slice(1, -1).some((part) => typeof part !== "string" && part.is === "name");
  return (
    <div ref={liftOverAll} className="notice glass" data-frame="off" popover="manual" aria-hidden="true" onAnimationEnd={onOver}>
      {crest === null ? <ReliefIcon name="teams" /> : <Crest code={crest} width={CREST_WIDTH} />}
      <p data-inside={isInside || undefined}>{words.map(drawn)}</p>
    </div>
  );
}

function drawn(part: Part, nth: number) {
  if (typeof part === "string") return part;
  if (part.is === "name") return <b key={nth}>{part.text}</b>;
  return (
    <strong key={nth}>
      {part.is === "coins" ? <CoinIcon /> : null}
      {part.text}
    </strong>
  );
}
