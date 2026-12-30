import { z } from "zod";

import { MAX_ENTRY_FEE } from "./economy.js";
import {
  maxRoomNumberOfRounds,
  minRoomNumberOfRounds
} from "./roomTypes.js";
import { giftRequest } from "./tableGifts.js";
import { reactionIdSchema } from "./tableReactions.js";

// ---- Atkārtoti lietotie primitīvi ----
/**
 * Identitātes/īso virkņu garuma robeža (M4, F4). Visas klienta-kontrolētās īsās
 * virknes (id, kodi, protokola versija, turnId) kļūst par map atslēgām un log
 * laukiem, tāpēc bez robežas neautentificēts klients varētu sūtīt vairāku megabaitu
 * virkni un pastiprināt atmiņas/žurnālu patēriņu. UUID (faktiskais formāts) ~36 rakstzīmes.
 */
export const maxIdentifierLength = 128;
/** How the id of a bot begins, which the server gives it. */
export const BOT_ID_PREFIX = "bot:";
/**
 * Čata teksta augšējā robeža shēmas līmenī (F4) — rupja DoS aizsardzība pirms
 * validācijas. Autoritatīvais redzamais limits (200 zīmes pēc `trim`) paliek
 * `LobbyChat`; šī robeža ar rezervi to nemaina, tikai bloķē milzu kadrus.
 */
export const maxChatTextLength = 1000;
/**
 * A text as the database can keep it. PostgreSQL has no U+0000 in any text, and `jsonb` refuses half of a surrogate
 * pair as well; in a column of text either database makes U+FFFD of such a half, and so does this of both. Nothing the
 * game gives out has that sign in it: whoever is looked up by such a text is not found.
 */
export const storableText = (text: string): string => text.replace(/[\0\p{Surrogate}]/gu, "\ufffd");
/** Whether the database keeps a text as it is. */
export const isStorableText = (text: string): boolean => storableText(text) === text;
const nonEmpty = z.string().min(1).max(maxIdentifierLength);
const pip = z.number().int().min(0).max(6);
// `trim` PIRMS `min(1)`: tikai atstarpju id ir tukšs id un krīt jau pie robežas
// (serveris id apgriež; neapgriezts " " agrāk izraisīja neķertu kļūdu sesiju slānī).
// A page chooses its own id, and a room knows its seats by them: nobody may come as one of its bots. A match is written
// down with the ids of all its players, so one that can not be kept would cost the others their record.
const clientId = z
  .string()
  .trim()
  .min(1)
  .max(maxIdentifierLength)
  .refine((id) => !id.startsWith(BOT_ID_PREFIX) && isStorableText(id));
const reconnectToken = z.string().max(maxIdentifierLength);

export const tileSchema = z.object({
  side1: pip,
  side2: pip
});

export const moveSchema = z.object({
  tile: tileSchema,
  declaredNumber: pip.optional()
});

export const visibilitySchema = z.enum(["public", "private"]);

/**
 * The signs of every code that players read, type and send each other, a room's and a personal link's: 32, none of
 * them easily taken for another (no I, O, 0 and 1). A random byte gives each of them equally often.
 */
export const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
/** A code of so many of these signs. */
export const codeSchema = (length: number) => z.string().regex(new RegExp(`^[${CODE_ALPHABET}]{${length}}$`, "u"));
export const ROOM_CODE_LENGTH = 8;

/**
 * The code of a room as the server writes it, in capitals: whoever reads one from a person makes them capitals first.
 * The messages below take any text as a code, for a mistyped one is no broken message: its answer is `ROOM_NOT_FOUND`.
 */
export const roomCodeSchema = codeSchema(ROOM_CODE_LENGTH);

// ---- Klienta → serveris ziņojumi ----
export const helloSchema = z.object({
  type: z.literal("HELLO"),
  protocolVersion: nonEmpty,
  clientBuild: z.string().max(maxIdentifierLength),
  clientId,
  reconnectToken: reconnectToken.optional(),
  // Opcionālā autentifikācija: ja dots derīgs tokens, serveris atrisina lietotāju
  // un pārraksta publisko displayId ar username. Nederīgs/iztrūkstošs → anonīms.
  authToken: z.string().max(maxIdentifierLength).optional(),
  /**
   * What the client understands beyond protocol version 1, by name. The server
   * sends a kind of message only to connections that named it, so a client
   * built before that kind existed never receives it, and the version, which
   * is matched exactly, never has to change. Names the server does not know
   * are ignored.
   */
  capabilities: z.array(z.string().max(32)).max(16).optional()
});

export const listRoomsSchema = z.object({ type: z.literal("LIST_ROOMS") });

export const createRoomSchema = z.object({
  type: z.literal("CREATE_ROOM"),
  visibility: visibilitySchema.optional(),
  numberOfRounds: z.number().int().min(minRoomNumberOfRounds).max(maxRoomNumberOfRounds).optional(),
  fillWithBots: z.boolean().optional(),
  // Zelta monētu dalības maksa (Fāze 3): 0/izlaists = bezmaksas; > 0 = maksas istaba.
  // Augšējā robeža ir saprātīguma sargs (precizitāte/DoS); īstā robeža = hosta bilance,
  // ko serveris piespiež autoritatīvi pie debeta. Anonīms klients maksas istabu nedrīkst.
  entryFee: z.number().int().min(0).max(MAX_ENTRY_FEE).optional()
});

export const viewRoomSchema = z.object({
  type: z.literal("VIEW_ROOM"),
  roomId: nonEmpty.optional(),
  code: nonEmpty.optional()
}).refine((message) => message.roomId !== undefined || message.code !== undefined, {
  message: "VIEW_ROOM requires roomId or code."
});

/**
 * Without a seat the server finds one, the first empty one or else a bot's, and nothing is paid: a room with an entry
 * fee is only shown (`ROOM_VIEW`). Its fee is paid by who names a seat.
 */
export const joinRoomSchema = z.object({
  type: z.literal("JOIN_ROOM"),
  roomId: nonEmpty.optional(),
  code: nonEmpty.optional(),
  seatIndex: z.number().int().min(0).max(3).optional()
}).refine((message) => message.roomId !== undefined || message.code !== undefined, {
  message: "JOIN_ROOM requires roomId or code."
});

export const leaveRoomSchema = z.object({ type: z.literal("LEAVE_ROOM") });

/**
 * Host dzēš savu istabu, kamēr tā vēl GAIDA (WAITING). Bez payload (kā LEAVE_ROOM):
 * serveris atrod istabu pēc sūtītāja dalības (`requireCurrentRoom`) un neļauj
 * norādīt svešu `roomId`. Atšķiras no LEAVE_ROOM ar to, ka iznīcina visu istabu un
 * atbrīvo arī pievienotos spēlētājus. Serveris paliek autoritatīvs (host + WAITING).
 */
export const deleteRoomSchema = z.object({ type: z.literal("DELETE_ROOM") });

export const fillSeatsWithBotsSchema = z.object({ type: z.literal("FILL_SEATS_WITH_BOTS") });

export const startGameSchema = z.object({ type: z.literal("START_GAME") });

export const submitBidSchema = z.object({
  type: z.literal("SUBMIT_BID"),
  requestId: nonEmpty,
  roomId: nonEmpty,
  turnId: nonEmpty,
  bid: z.number().int().min(0).max(7)
});

export const submitMoveSchema = z.object({
  type: z.literal("SUBMIT_MOVE"),
  requestId: nonEmpty,
  roomId: nonEmpty,
  turnId: nonEmpty,
  move: moveSchema
});

/**
 * What a press on a back with Crystal Eye says in every game; whose it is, the server knows. `back` counts from 0 the
 * tiles of `seat` that lie face down for the sender: those in `revealed` and in the own `eyeTiles` are not among them.
 */
export const eyePress = {
  seat: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
  back: z.number().int().min(0).max(6)
};

/**
 * A press in the sender's own turn, which goes on. No event tells of it: the answer is the next `STATE_SNAPSHOT`, for
 * each player with what they may know. The same `requestId` sent again is one use.
 */
export const openEyeSchema = z.object({
  type: z.literal("OPEN_EYE"),
  requestId: nonEmpty,
  roomId: nonEmpty,
  turnId: nonEmpty,
  ...eyePress
});

/**
 * MP "supportHuman" padoma pieprasījums (B daļa). Serveris ir kvotas vārti (servera-
 * autoritatīva kvota `RoomEngine`); PADOMU PAŠU aprēķina KLIENTS (tam ir savs skats),
 * serveris tikai atskaita kvotu un atbild `HINT_GRANTED`/`HINT_DENIED` (D8). `requestId`
 * padara pieprasījumu idempotentu raunda/spēlētāja tvērumā — retry neatskaita divreiz (D9).
 * `turnId` sasaista padomu ar konkrēto kārtu (serveris pārbauda, ka tā ir pieprasītāja kārta).
 */
export const requestHintSchema = z.object({
  type: z.literal("REQUEST_HINT"),
  requestId: nonEmpty,
  roomId: nonEmpty,
  turnId: nonEmpty
});

export const playerResumeSchema = z.object({
  type: z.literal("PLAYER_RESUME"),
  roomId: nonEmpty
  // Piezīme (m5): nav `reconnectToken` — identitāte ir autoritatīva no HELLO
  // handshake (`ctx.identity`), tāpēc resume to nelasa. Klients PLAYER_RESUME ar
  // token nesūta; lauks bija mēms un maldinošs, tāpēc izņemts.
});

export const requestSnapshotSchema = z.object({
  type: z.literal("REQUEST_SNAPSHOT"),
  roomId: nonEmpty,
  lastSeq: z.number().int().min(0).optional()
});

export const sendChatSchema = z.object({
  type: z.literal("SEND_CHAT"),
  requestId: nonEmpty,
  text: z.string().max(maxChatTextLength)
});

/** A reaction to the table the sender plays at. Which seat it comes from, the server knows. */
export const sendReactionSchema = z.object({
  type: z.literal("SEND_REACTION"),
  reactionId: reactionIdSchema
});

/** A gift for another seat of the table the sender plays at. */
export const sendGiftSchema = z.object({ type: z.literal("SEND_GIFT"), ...giftRequest });

export const pingSchema = z.object({
  type: z.literal("PING"),
  clientTime: z.number()
});

/** Visu klienta ziņojumu diskriminētā union (pēc `type`). */
export const clientMessageSchema = z.union([
  helloSchema,
  listRoomsSchema,
  createRoomSchema,
  viewRoomSchema,
  joinRoomSchema,
  leaveRoomSchema,
  deleteRoomSchema,
  fillSeatsWithBotsSchema,
  startGameSchema,
  submitBidSchema,
  submitMoveSchema,
  openEyeSchema,
  requestHintSchema,
  playerResumeSchema,
  requestSnapshotSchema,
  sendChatSchema,
  sendReactionSchema,
  sendGiftSchema,
  pingSchema
]);

export type ClientMessage = z.infer<typeof clientMessageSchema>;
export type ClientMessageType = ClientMessage["type"];

export type Tile = z.infer<typeof tileSchema>;
export type Move = z.infer<typeof moveSchema>;

/**
 * Drošs ienākošā ziņojuma parsēšanas rezultāts. Gateway izmanto šo, lai
 * atgrieztu `INVALID_MESSAGE`, ja `success === false`.
 */
export function parseClientMessage(
  value: unknown
): { readonly success: true; readonly message: ClientMessage } | { readonly success: false; readonly error: string } {
  const result = clientMessageSchema.safeParse(value);
  if (result.success) {
    return { success: true, message: result.data };
  }
  return { success: false, error: result.error.message };
}
