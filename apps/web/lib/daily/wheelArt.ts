/** The pictures of the wheel: its parts, and the two fields that are no tile and no coin. */
const NAMES = ["disc", "rim", "hub", "pointer", "ring", "chest", "respin"] as const;

export const wheelPicture = (name: (typeof NAMES)[number]): string => `/assets/daily/wheel/${name}.webp`;

export const WHEEL_PICTURES: readonly string[] = NAMES.map(wheelPicture);
