/**
 * When what is seen begins as a tile is opened, in ms from the moment the eye begins to open over it. The sound is made to
 * these times. Everybody at the table hears the same, whatever they see: at `clear` the team sees the value, and the others
 * see the eye shut.
 */
export const EYE = {
  /** The lids are open, and the ray goes through the tile. */
  ray: 180,
  /** The back turns to clear glass. */
  clear: 340,
  /** The tile lies in its place. */
  over: 500
} as const;
