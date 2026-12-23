import type { cup, CupTableReplyCode } from "@domino-poker/shared";

import { isReactionRefusal, type ReactionLine, type ReactionNews } from "../../reactions/news";
import type { TableChannel } from "../live/cupLive";
import { sameTable } from "./tableState";

/** The reactions at one cup table, on the socket of its frames. The table's state never sees them. */
export function cupReactions(channel: TableChannel, table: cup.TableKey, requestId: () => string): ReactionLine {
  /** The player's own, until they are answered. */
  const asked = new Set<string>();

  const newsOf = (message: cup.TableServerMessage): ReactionNews | null => {
    if (message.type === "CUP_TABLE_REACTION") return sameTable(message, table) ? { kind: "shown", seat: message.seat, reactionId: message.reactionId } : null;
    if (message.type !== "CUP_TABLE_REPLY" || message.requestId === undefined || !asked.delete(message.requestId)) return null;
    return message.ok ? null : { kind: "refused", reason: reasonOf(message.code) };
  };

  return {
    send: (reactionId) => {
      const id = requestId();
      const gone = channel.send({ type: "CUP_TABLE_REACTION_SEND", requestId: id, table, reactionId });
      if (gone) asked.add(id);
      return gone;
    },
    subscribe: (listener) =>
      channel.subscribe((message) => {
        const news = newsOf(message);
        if (news !== null) listener(news);
      })
  };
}

const reasonOf = (code: CupTableReplyCode) => (isReactionRefusal(code) ? code : "not_playing");
