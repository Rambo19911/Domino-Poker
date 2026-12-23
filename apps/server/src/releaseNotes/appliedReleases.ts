import { update } from "@domino-poker/shared";

import type { AppliedRelease } from "../storage/ReleaseNotesStore.js";

export interface AppliedReleasesInput {
  /** The version of the server that starts. */
  readonly current: string;
  readonly now: number;
  /** The notes this release carries: its own and every earlier one's. */
  readonly files: readonly Pick<update.ReleaseFile, "version" | "built">[];
  readonly recorded: readonly AppliedRelease[];
}

/**
 * What a starting server adds to the record of releases. The rule:
 *   - itself, now, unless it is recorded;
 *   - a version between the last recorded one before it and itself never ran: it
 *     came with this one, at the same time;
 *   - any older version was there before anyone kept a record (the service's first
 *     start, or notes written later): the best date known is the day it was built.
 * What is recorded is never changed, so starting again adds nothing.
 */
export function planAppliedReleases({ current, now, files, recorded }: AppliedReleasesInput): readonly AppliedRelease[] {
  const known = new Map(recorded.map((release) => [release.version, release]));
  const appliedAt = known.get(current)?.appliedAt ?? now;
  const isEarlier = (version: string): boolean => update.compareVersions(version, current) < 0;
  const ranBefore = recorded.map((release) => release.version).filter(isEarlier).sort(update.compareVersions).at(-1);
  const older = files
    .filter(({ version }) => isEarlier(version) && !known.has(version))
    .map(({ version, built }): AppliedRelease =>
      ranBefore !== undefined && update.compareVersions(version, ranBefore) > 0
        ? { version, appliedAt, appliedWith: current }
        : { version, appliedAt: noonOf(built), appliedWith: null }
    );
  return known.has(current) ? older : [...older, { version: current, appliedAt, appliedWith: null }];
}

const DAY_MS = 86_400_000;

/** Noon in UTC is the same day almost everywhere players are. */
function noonOf(day: string): number {
  return Date.parse(`${day}T12:00:00Z`);
}

/** Whether a release's time is the instant it came, and not `noonOf` the only day known of it: no server starts at noon to the millisecond. */
export function isHourKnown(appliedAt: number): boolean {
  return appliedAt % DAY_MS !== DAY_MS / 2;
}
