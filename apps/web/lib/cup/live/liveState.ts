import { cup } from "@domino-poker/shared";

import { topicData, type CupFrame } from "./frames";

/**
 * What the client holds of the cup's live topics, and the one rule for a frame
 * that arrives: a snapshot is always taken; a delta only on top of the version
 * it was made from. A delta that does not fit (a version missed, or data that
 * would not be drawable) asks for the topic again.
 *
 * Pure: the socket and the clock are the caller's.
 */
export interface Held<T> {
  readonly v: number;
  readonly data: T;
}

export interface LiveState {
  readonly summary: Held<cup.SummaryTopic> | null;
  /** `null` data: the cup has no runners-up race. */
  readonly race: Held<cup.RaceTopic | null> | null;
  readonly me: Held<cup.MeTopic> | null;
  /** By stage index; `null` data: the stage is not drawn. */
  readonly stages: Readonly<Record<number, Held<cup.StageTopic | null>>>;
  /** The server's clock minus this one's, from the latest snapshot; null before the first. */
  readonly offset: number | null;
  /** The server would not send `me`: the connection is a guest's. */
  readonly guest: boolean;
}

export const EMPTY_LIVE: LiveState = { summary: null, race: null, me: null, stages: {}, offset: null, guest: false };

export interface Received {
  readonly state: LiveState;
  /** A topic whose delta did not fit: ask for it whole. */
  readonly resync: cup.SharedTopic | null;
}

/** `localNow`: this client's clock when the frame arrived. */
export function receive(state: LiveState, frame: CupFrame, localNow: number): Received {
  switch (frame.kind) {
    case "snapshot":
      return {
        state: { ...hold(state, frame, frame.v), offset: frame.now - localNow, guest: frame.topic === "me" ? false : state.guest },
        resync: null
      };
    case "delta":
      return applyDelta(state, frame);
    case "error":
      return { state: frame.code === "CUP_LIVE_SIGN_IN_REQUIRED" ? { ...state, me: null, guest: true } : state, resync: null };
    default:
      return { state, resync: null };
  }
}

function applyDelta(state: LiveState, frame: Extract<CupFrame, { kind: "delta" }>): Received {
  const held = heldOf(state, frame.topic);
  if (held === null) {
    // Not a topic this client holds: nothing to apply it to, and nothing it waits for.
    return { state, resync: null };
  }
  if (held.v !== frame.from) {
    return { state, resync: frame.topic };
  }
  const data = topicData(frame.topic, cup.applyOps(held.data, frame.ops));
  return data === undefined ? { state, resync: frame.topic } : { state: hold(state, data, frame.v), resync: null };
}

/** The topics held now, with their versions: `have` of the next subscription. */
export function versions(state: LiveState): Record<string, number> {
  const have: Record<string, number> = {};
  if (state.summary !== null) have.summary = state.summary.v;
  if (state.race !== null) have.race = state.race.v;
  for (const [index, held] of Object.entries(state.stages)) {
    have[`stage:${index}`] = held.v;
  }
  return have;
}

/** Lets go of the topics not in `topics`: a stage no longer followed is dropped, and `me` when it is not asked for. */
export function keepOnly(state: LiveState, topics: readonly cup.LiveTopic[]): LiveState {
  const stages: Record<number, Held<cup.StageTopic | null>> = {};
  for (const [index, held] of Object.entries(state.stages)) {
    if (topics.includes(`stage:${Number(index)}`)) stages[Number(index)] = held;
  }
  return {
    ...state,
    summary: topics.includes("summary") ? state.summary : null,
    race: topics.includes("race") ? state.race : null,
    me: topics.includes("me") ? state.me : null,
    stages
  };
}

function heldOf(state: LiveState, topic: cup.LiveTopic): Held<unknown> | null {
  if (topic === "summary") return state.summary;
  if (topic === "race") return state.race;
  if (topic === "me") return state.me;
  return state.stages[stageIndex(topic)] ?? null;
}

function hold(state: LiveState, value: cup.TopicData, v: number): LiveState {
  switch (value.topic) {
    case "summary":
      return { ...state, summary: { v, data: value.data } };
    case "race":
      return { ...state, race: { v, data: value.data } };
    case "me":
      return { ...state, me: { v, data: value.data } };
    default:
      return { ...state, stages: { ...state.stages, [stageIndex(value.topic)]: { v, data: value.data } } };
  }
}

export function stageIndex(topic: `stage:${number}`): number {
  return Number(topic.slice("stage:".length));
}
