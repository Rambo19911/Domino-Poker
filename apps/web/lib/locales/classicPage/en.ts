/**
 * The public Classic Domino rules page's own texts, English. This file defines
 * the keys: every other language has the same keys, with the same placeholders.
 *
 * Only what the page has and the game has not is here: the words a search
 * engine shows for it, its lead and the page's few labels. The rules, their
 * headings and the page's heading are the game's own texts (`locales/classic`),
 * so a rule is written once and the page can not say it differently.
 *
 * - `title` and `description` are the page's `<title>` and meta description:
 *   each language its own, the description 50–160 characters.
 * - `lead` is the page's first paragraph: the lobby's sentence about the game
 *   (`aboutClassic`), except that the lobby names the one target a game starts
 *   at and the page the points one chooses from, `{min}` to `{max}`.
 * - `{game}` is "Classic Domino" and `{site}` "Domino Poker": neither name is translated.
 * - No text has a number in it. The page's numbers come from the configuration.
 * - `shareImageAlt` says what the page's sharing image shows (`SHARING_IMAGES.classic`),
 *   `tableImageAlt` what the screenshot in the page shows (`SCREENSHOT_FILES.classicTable`),
 *   and `tableImageCaption` is the visible line under that screenshot. They describe
 *   the pictures as they are: change them when the pictures are taken anew.
 */
export const en = {
  title: "Classic Domino Rules — How to Play Block Dominoes Online",
  description:
    "How to play Classic Domino, the block domino game for four: the deal, who starts, turns and passing, blocked rounds, scoring, open rooms and the pot.",
  lead: "Classic Domino: match the open ends of the line, be the first to play your last tile, and play to the points you choose, from {min} to {max}, against bots or real players.",
  contents: "Contents",
  play: "Play {game}",
  footer: "{game} is part of {site}, a free, open-source browser game.",
  shareImageAlt: "A Classic Domino table mid-round: the line of tiles in the centre, the player's hand along the bottom, the scoreboard with the open ends, and the Classic Domino emblem.",
  tableImageAlt: "A Classic Domino table against three bots: six tiles laid in a line across the centre, the player's hand along the bottom with the playable tiles lit, and the scoreboard showing the open ends.",
  tableImageCaption: "The table: the line grows from both ends, and the scoreboard shows which numbers can be played next."
} as const;
