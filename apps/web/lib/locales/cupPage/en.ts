/**
 * The public page about the Weekly Cup: its own texts, English. This file
 * defines the keys: every other language has the same keys, with the same
 * placeholders.
 *
 * Only what the page has and the game has not is here: the words a search
 * engine shows for it, its lead and a few labels. The rules, their headings,
 * the page's heading and the words of its facts are the cup's own texts
 * (`locales/cup`), so a rule is written once and the page can not say it
 * differently.
 *
 * - `{cup}` is the tournament's name as people read it (the cup's `title`:
 *   "Weekly Challenge") and `{site}` is "Domino Poker". `{cup}` stands only
 *   where the name needs no case ending: as the subject, or before a colon.
 * - `title` and `description` are the page's `<title>` and meta description:
 *   each language its own, the description 50–160 characters with the names in.
 * - No text has a number in it. The page's numbers come from the configuration.
 * - `starts` is the label of the fact that says the weekday and the hour.
 * - `patrons` says what a patron of the tournament is, under the cup's own word for them (`patTitle`).
 * - `play` is the link into the game, at the tournament's own screen.
 * - `shareImageAlt` says what the page's sharing image shows
 *   (`SHARING_IMAGES.cup`): change it when the picture is taken anew. The
 *   emblem's words, "Weekly Cup", are part of the picture in every language.
 */
export const en = {
  title: "{cup} — the Weekly {site} Tournament",
  description: "The weekly {site} tournament: how the live knockout is played, registration and check-in, the clocks, and how the finalists share the prize pool.",
  lead: "{cup} is the weekly {site} tournament: a live knockout open to every player with an account. The entry fee and the prizes are gold coins, the game's virtual currency with no real-world value.",
  contents: "Contents",
  starts: "Starts every week",
  patrons: "Until the start, any player with an account can give coins: half goes to the prizes, half leaves the game. Patrons wear a badge until the final ends and keep an emblem and a trophy. If the tournament is cancelled, every coin comes back.",
  play: "Open the tournament in the game",
  footer: "{cup} is part of {site}, a free, open-source browser game.",
  shareImageAlt: "{cup}: the tournament's overview with registration open, showing the countdown to the next start, the prize pool and how the finalists share it, the path from the heats to the final, and the Weekly Cup emblem."
} as const;
