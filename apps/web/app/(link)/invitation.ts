import { inviteCodeSchema, roomCodeSchema } from "@domino-poker/shared";

import { friendMessagesOf } from "../../lib/friends/texts";
import { translator } from "../../lib/text/translate";
import { GAME_PATH, SHARING_IMAGES, SITE_NAME, type SharingImage } from "../../lib/site";

/**
 * English for everybody: a messenger does not say whose preview it draws, and the page is gone before it is read. What is
 * read on the page alone, the words of its button, is in no other language.
 */
const t = translator("en", friendMessagesOf("en"));

export const ABOUT = t("previewAbout", { game: SITE_NAME });

const isRoomCode = (code: string): boolean => roomCodeSchema.safeParse(code).success;
const isOwnCode = (code: string): boolean => inviteCodeSchema.safeParse(code).success;

interface LinkKind {
  readonly sentence: string;
  readonly button: string;
  /** `alt` is for who does not see the preview; on the page the sentence stands beside the picture. */
  readonly image: SharingImage & { readonly alt: string };
  /** The codes an address may have, in their order, each with its name after the lobby's `#`. The first is always there. */
  readonly codes: readonly { readonly name: string; readonly isCode: (code: string) => boolean }[];
}

const FRIEND = { name: "friend", isCode: isOwnCode };

/** The links between players, by the first part of their address: `/j/<room>`, `/j/<room>/<own code>`, `/i/<own code>`. */
export const LINK_KINDS = {
  j: {
    sentence: t("previewTable"),
    button: "Take a seat",
    image: {
      ...SHARING_IMAGES.table,
      alt: "A green armchair with a domino tile on its seat stands free at a round domino table in a club with marble columns."
    },
    codes: [{ name: "join", isCode: isRoomCode }, FRIEND]
  },
  i: {
    sentence: t("previewFriend"),
    button: "Open the game",
    image: {
      ...SHARING_IMAGES.friend,
      alt: "Two tall green doors stand open to a lit club room with a round domino table, and a green armchair waits in front of them."
    },
    codes: [FRIEND]
  }
} as const satisfies Record<string, LinkKind>;

export type LinkKindId = keyof typeof LINK_KINDS;

/** What a link's address comes to: the link's own address, and where in the game it leads. */
export interface Invitation {
  readonly address: string;
  readonly goesTo: string;
}

/**
 * Reads what stands after `/j` or `/i`. Anybody can write anything there, and only codes of the agreed form go on: the
 * address is read as far as it is good, so that a friend's seat is not lost with a damaged code of who invites. With
 * no good code it leads to the plain lobby.
 * Small letters are taken too: a link seen on a phone is typed on a computer.
 */
export function readInvitation(kind: LinkKindId, parts: readonly string[] = []): Invitation {
  const known: LinkKind["codes"] = LINK_KINDS[kind].codes;
  const written = parts.map((part) => part.toUpperCase());
  const firstBad = written.findIndex((code, nth) => !known[nth]?.isCode(code));
  const codes = firstBad === -1 ? written : written.slice(0, firstBad);
  const hash = codes.map((code, nth) => `${known[nth]?.name}=${code}`).join("&");
  return { address: ["", kind, ...codes].join("/"), goesTo: hash === "" ? GAME_PATH : `${GAME_PATH}#${hash}` };
}
