import type { social } from "@domino-poker/shared";

/** The talk the player looks at. */
export interface OpenedTalk {
  readonly person: social.Person;
  /** They have pressed to write to them, not to read: the keyboard goes to the field. */
  readonly toWrite: boolean;
}

/** The talk the player tells the administrator of. */
export interface ReportedTalk {
  readonly person: social.Person;
  readonly threadId: string;
}
