import type { BossMood } from "./bossMoods";
import type { Boss } from "./bosses";

/** The arena's emblem: its plate on the lobby's wheel, its button on a phone, and the head of its layer. */
export const ARENA_EMBLEM_SRC = "/assets/shop/boss/arena.webp";

/** The arena's name: the same in every language. */
export const ARENA_NAME = "Boss Arena";

const MOVING = "/assets/live/boss";

/** The arena's emblem, looking round. */
export const ARENA_EMBLEM_LOOP = `${MOVING}/arena.avif`;

type BossId = Boss["id"];
const nameOf = (id: BossId): string => id.slice("boss.".length);

/** A boss's face in the circle of an avatar: at rest, or in a mood. */
export const bossFaceClip = (id: BossId, mood: BossMood | "idle"): string => `${MOVING}/${nameOf(id)}-face-${mood}.avif`;

/** A boss as the arena shows it: at rest, or as it calls the player to the table. */
export const bossFigureClip = (id: BossId, what: "idle" | "taunt"): string => `${MOVING}/${nameOf(id)}-${what}.avif`;
