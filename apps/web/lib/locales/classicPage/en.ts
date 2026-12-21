import { OG_IMAGE } from "../../site";

/**
 * The public Classic Domino rules page's own texts, English. This file defines
 * the keys: every other language has the same keys, with the same placeholders.
 *
 * Only what the page has and the game has not is here: the words a search
 * engine shows for it and the page's few labels. The rules, their headings, the
 * page's heading and its lead are the game's own texts (`locales/classic`), so
 * a rule is written once and the page can not say it differently.
 *
 * - `title` and `description` are the page's `<title>` and meta description:
 *   each language its own, the description 50–160 characters.
 * - `{game}` is "Classic Domino" and `{site}` "Domino Poker": neither name is translated.
 * - No text has a number in it. The page's numbers come from the configuration.
 * - `shareImageAlt` says what the site's one sharing image shows (`OG_IMAGE`).
 */
export const en = {
  title: "Classic Domino Rules — How to Play Block Dominoes Online",
  description:
    "How to play Classic Domino, the block domino game for four: the deal, who starts, turns and passing, blocked rounds, scoring, open rooms and the pot.",
  contents: "Contents",
  play: "Play {game}",
  footer: "{game} is part of {site}, a free, open-source browser game.",
  shareImageAlt: OG_IMAGE.alt.en
} as const;
