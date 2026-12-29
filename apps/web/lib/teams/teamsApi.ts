import {
  answerApplicationSchema,
  coinRequestSchema,
  declineRequestSchema,
  depositCoinsSchema,
  depositedCoinsSchema,
  disbandTeamSchema,
  foundedTeamSchema,
  foundTeamSchema,
  freeNameSchema,
  giveCoinsSchema,
  grantRequestsSchema,
  investedCoinsSchema,
  leftTeamSchema,
  readSchema,
  removedMemberSchema,
  removeMemberSchema,
  requestCoinsSchema,
  requestedCoinsSchema,
  saidInTeamSchema,
  sawEndingSchema,
  sawIncomeSchema,
  sawLevelSchema,
  teamChatReadSchema,
  teamChatSchema,
  teamCommandSchema,
  teamDeedSchema,
  teamHistorySchema,
  teamMemberSchema,
  teamRefusedSchema,
  translatedTeamLineSchema,
  type FreeName,
  type KeptChat,
  type readTeamChatSchema,
  type sayInTeamSchema,
  type TeamHistory,
  type TeamRefused,
  type translateTeamLineSchema
} from "@domino-poker/shared";
import { z } from "zod";

import { jsonInit, requestJson, type AuthResult } from "../auth/authApi";
import { ONCE_MORE_MS, retryUnanswered, unanswered } from "../auth/retryUnanswered";
import { inTime } from "../daily/inTime";
import { refusalIn, type NoAnswer } from "../friends/deeds";
import type { Viewer } from "../friends/viewer";
import { newUuid } from "../newUuid";
import { readSessionStorage, writeSessionStorage } from "../safeStorage";

/** What a player does in Teams, by its route under `/teams`: what goes there, and what comes back. `path`: the route, where one takes several shapes. */
const DEEDS = {
  create: { body: foundTeamSchema, said: foundedTeamSchema },
  apply: { body: teamCommandSchema, said: teamDeedSchema },
  "apply/cancel": { body: teamCommandSchema, said: teamDeedSchema },
  "apply/read": { body: teamCommandSchema, said: readSchema },
  seen: { body: sawEndingSchema, said: readSchema },
  "seen/income": { path: "seen", body: sawIncomeSchema, said: readSchema },
  "seen/level": { path: "seen", body: sawLevelSchema, said: readSchema },
  "applications/answer": { body: answerApplicationSchema, said: teamDeedSchema },
  leave: { body: teamCommandSchema, said: leftTeamSchema },
  keep: { body: teamCommandSchema, said: teamDeedSchema },
  disband: { body: disbandTeamSchema, said: teamDeedSchema },
  leader: { body: teamMemberSchema, said: teamDeedSchema },
  remove: { body: removeMemberSchema, said: removedMemberSchema },
  deposit: { body: depositCoinsSchema, said: depositedCoinsSchema },
  invest: { body: depositCoinsSchema, said: investedCoinsSchema },
  request: { body: requestCoinsSchema, said: requestedCoinsSchema },
  "request/cancel": { body: coinRequestSchema, said: teamDeedSchema },
  decline: { body: declineRequestSchema, said: teamDeedSchema },
  grant: { body: grantRequestsSchema, said: teamDeedSchema },
  give: { body: giveCoinsSchema, said: teamDeedSchema }
} as const satisfies Readonly<Record<string, { readonly path?: string; readonly body: z.ZodObject; readonly said: z.ZodType }>>;

export type Deed = keyof typeof DEEDS;
/** What the page has to say with a deed. The id of a press it need not know of: that is made here. */
export type Body<D extends Deed> = Omit<z.input<(typeof DEEDS)[D]["body"]>, "pressId">;
export type Said<D extends Deed> = z.output<(typeof DEEDS)[D]["said"]>;

/** Why nothing was done, or why nobody knows: the server's word with what belongs to it, or what may stop any question. */
export type Refused = TeamRefused | { readonly error: NoAnswer | "signedOut" };
type OutcomeOf<Told> = { readonly ok: true; readonly said: Told } | { readonly ok: false; readonly refused: Refused };
export type Outcome<D extends Deed> = OutcomeOf<Said<D>>;

/** The presses on their way, by their names. */
const onWay = new Map<string, Promise<unknown>>();

/**
 * Does it, for the account that pressed. The same press while the first is on its way is that one: both hear what comes of
 * it. When no answer comes it is sent once more by itself, and a later press of the same is sent as the same one too, so
 * coins move once however often it is pressed.
 */
export function doTeamDeed<D extends Deed>(who: Viewer, deed: D, body: Body<D>): Promise<Outcome<D>> {
  const name = JSON.stringify([who.key, deed, Object.entries(body).sort()]);
  const before = onWay.get(name) as Promise<Outcome<D>> | undefined;
  if (before !== undefined) return before;
  const outcome = send(who.token, deed, body, name).finally(() => onWay.delete(name));
  onWay.set(name, outcome);
  return outcome;
}

async function send<D extends Deed>(token: string, deed: D, body: Body<D>, name: string): Promise<Outcome<D>> {
  const { path = deed, body: form, said: answers }: { readonly path?: string; readonly body: z.ZodObject; readonly said: z.ZodType } = DEEDS[deed];
  const whole = "pressId" in form.shape ? { ...body, pressId: idOfPress(name) } : body;
  const outcome = await post(token, path, whole, answers);
  if (saysWhatBecameOfIt(outcome)) forgetPress(name);
  return outcome as Outcome<D>;
}

/** Sent once more by itself when no answer comes: whatever goes here may come twice. */
async function post<Told>(token: string, path: string, form: object, answers: z.ZodType<Told>): Promise<OutcomeOf<Told>> {
  const answer = await retryUnanswered(async () => asAnswer(await requestJson<unknown>(`/teams/${path}`, inTime(jsonInit("POST", form, token)))), ONCE_MORE_MS);
  if (!answer.ok) return { ok: false, refused: whyNot(answer) };
  const said = answers.safeParse(answer.data);
  return said.success ? { ok: true, said: said.data } : { ok: false, refused: { error: "failed" } };
}

/** A no in the server's own words is an answer. By its status alone, 503, it would be asked for once more. */
const asAnswer = (answer: AuthResult<unknown>): AuthResult<unknown> => (answer.ok || wordsIn(answer.body) === undefined ? answer : { ...answer, status: 409 });

const wordsIn = (body: unknown): TeamRefused | undefined => teamRefusedSchema.safeParse(body).data;

function whyNot(answer: Extract<AuthResult<unknown>, { readonly ok: false }>): Refused {
  const told = wordsIn(answer.body);
  if (told !== undefined) return told;
  if (answer.status === 401) return { error: "signedOut" };
  return { error: unanswered(answer.status) ? "noConnection" : refusalIn(answer, []) };
}

/** What stops a press before the server looks for it: the same press may have been done by an earlier try. */
const NOT_ABOUT_IT: ReadonlySet<Refused["error"]> = new Set(["switched_off", "signedOut", "tooFast", "noConnection", "failed"] as const);
const saysWhatBecameOfIt = (outcome: OutcomeOf<unknown>): boolean => outcome.ok || !NOT_ABOUT_IT.has(outcome.refused.error);

const OPEN_KEY = "domino-poker-team-presses";
const openSchema = z.array(z.tuple([z.string(), z.uuid()]));
/** The ids of the presses of which nobody knows yet what became of them, by the names of the presses. */
let openIds: Map<string, string> | undefined;

/** They outlive a page that is loaded again. */
function keptIds(): Map<string, string> {
  try {
    return new Map(openSchema.parse(JSON.parse(readSessionStorage(OPEN_KEY) ?? "[]")));
  } catch {
    return new Map();
  }
}

function idOfPress(name: string): string {
  openIds ??= keptIds();
  const id = openIds.get(name) ?? newUuid();
  keepIds(openIds.set(name, id));
  return id;
}

function forgetPress(name: string): void {
  if (openIds?.delete(name)) keepIds(openIds);
}

const keepIds = (ids: ReadonlyMap<string, string>): boolean => writeSessionStorage(OPEN_KEY, JSON.stringify([...ids]));

/** Null: it did not come. */
async function read<Told>(token: string, path: string, schema: z.ZodType<Told>): Promise<Told | null> {
  const answer = await requestJson<unknown>(`/teams/${path}`, inTime(jsonInit("GET", undefined, token)));
  return answer.ok ? (schema.safeParse(answer.data).data ?? null) : null;
}

/** A page of the books of the player's bank, the newest row first. `before`: the `next` of the page before. */
export const fetchTeamHistory = (token: string, before?: number): Promise<TeamHistory | null> =>
  read(token, before === undefined ? "history" : `history?before=${before}`, teamHistorySchema);

/** All that is kept of the chat of the player's team. */
export const fetchTeamChat = (token: string): Promise<KeptChat | null> => read(token, "chat", teamChatSchema);

/** Writes into the chat. The same `pressId` is the same line, however often it comes. */
export const sayInTeam = (token: string, words: z.input<typeof sayInTeamSchema>): Promise<OutcomeOf<z.output<typeof saidInTeamSchema>>> => post(token, "chat", words, saidInTeamSchema);

/** The player has seen the chat up to this line. */
export const readTeamChat = (token: string, upTo: z.input<typeof readTeamChatSchema>): Promise<OutcomeOf<z.output<typeof teamChatReadSchema>>> => post(token, "chat/read", upTo, teamChatReadSchema);

/** The words of a line in another language. Null: there is no translation, whatever the reason. */
export async function translateTeamLine(token: string, line: z.input<typeof translateTeamLineSchema>): Promise<string | null> {
  const outcome = await post(token, "chat/translate", line, translatedTeamLineSchema);
  return outcome.ok ? outcome.said.translatedText : null;
}

/** Whether a team could be founded with this name, this tag, or both, as they are typed. */
export const fetchFreeName = (token: string, wish: { readonly name?: string; readonly tag?: string }): Promise<FreeName | null> =>
  read(token, `free?${new URLSearchParams(wish)}`, freeNameSchema);
