import type { cup, CupTableReplyCode } from "@domino-poker/shared";

import { giftRefusal, isReactionRefusal, type ReactionLine, type ReactionNews } from "../../reactions/news";
import type { TableChannel } from "../live/cupLive";
import { sameTable } from "./tableState";

/** The reactions and gifts at one cup table, on the socket of its frames. The table's state never sees a reaction. */
export function cupReactions(channel: TableChannel, table: cup.TableKey, requestId: () => string): ReactionLine {
  /** The player's own requests, until they are answered. */
  const asked = new Map<string, "reaction" | "gift">();
  const ask = (kind: "reaction" | "gift", message: cup.TableClientMessage): boolean => {
    const gone = channel.send(message);
    if (gone) asked.set(message.requestId, kind);
    return gone;
  };

  const newsOf = (message: cup.TableServerMessage): ReactionNews | null => {
    if (message.type === "CUP_TABLE_REACTION") return sameTable(message, table) ? { kind: "shown", seat: message.seat, reactionId: message.reactionId } : null;
    if (message.type === "CUP_TABLE_GIFT") {
      const { fromSeat, toSeat, giftId } = message;
      return sameTable(message, table) ? { kind: "given", gift: { fromSeat, toSeat, giftId } } : null;
    }
    if (message.type !== "CUP_TABLE_REPLY" || message.requestId === undefined) return null;
    const kind = asked.get(message.requestId);
    asked.delete(message.requestId);
    if (kind === undefined) return null;
    if (kind === "gift") return message.ok ? { kind: "giftTaken" } : { kind: "giftRefused", reason: giftRefusal(message.code) ?? "other" };
    return message.ok ? null : { kind: "refused", reason: reasonOf(message.code) };
  };

  return {
    send: (reactionId) => ask("reaction", { type: "CUP_TABLE_REACTION_SEND", requestId: requestId(), table, reactionId }),
    give: ({ toSeat, giftId, uuid }) => ask("gift", { type: "CUP_TABLE_GIFT_SEND", requestId: requestId(), table, toSeat, giftId, uuid }),
    subscribe: (listener) =>
      channel.subscribe((message) => {
        const news = newsOf(message);
        if (news !== null) listener(news);
      })
  };
}

const reasonOf = (code: CupTableReplyCode) => (isReactionRefusal(code) ? code : "not_playing");
