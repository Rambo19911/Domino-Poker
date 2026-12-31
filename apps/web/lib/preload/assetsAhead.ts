import { AVATAR_IDS, avatarFilePath, RANKED_BADGE_LIMIT, rankToBadge, STICKER_PACKS, TROPHY_IDS, type PublicLoadout, type SeasonId } from "@domino-poker/shared";

import { SPINNING_COIN } from "../../components/CoinGif";
import { WINNER_GIFS } from "../../components/WinnerGif";
import { effectFiles, PLACE_SOUNDS, TABLE_SOUNDS, type EffectFiles } from "../audio/effectFiles";
import { cavePicture, cavePieces } from "../background/cave";
import { MOTION, starPictures } from "../background/motion";
import { bossFaceClip, bossFigureClip } from "../boss/bossArt";
import { BOSS_MOODS } from "../boss/bossMoods";
import { BOSS_FACES, BOSSES } from "../boss/bosses";
import { WHEEL_PICTURES } from "../daily/wheelArt";
import { badgeAssetPath } from "../leaderboard/badgeAsset";
import { climbTo, LEVELS, medalOf, WINDOW_PICTURES } from "../league/leaguePictures";
import { POT_CHEST_TIERS } from "../mp/potChest";
import { PARCEL_PICTURES } from "../parcels/parcelFiles";
import { PUZZLE_PICTURES } from "../puzzles/pictures";
import { artPath, artPathsOf, cardPicture, clubScenePath, COIN_PICTURE, framePath, isCrestHologram, isLivingCrystal, isLivingFrame, LIVING_FRAME_PIECES, LIVING_PICTURES, sageLoopPath, SMALL_FRAME_PATHS, stickerPath, tabArtPath, themeArt } from "../store/shopArt";
import { onShow, SHOP_ITEMS, SHOP_TABS } from "../store/shopTabs";
import { RING, ringAhead, type RingBonus } from "../teams/bonuses";
import { SAFE } from "../teams/brand";
import { wornCrestParts } from "../teams/crestDrawing";
import type { TeamAhead } from "../teams/crystal";
import { crystalGrowth, crystalPictures, LAMP_LIGHT } from "../teams/crystalPictures";
import { FILMS } from "../teams/films";
import { soundOf } from "../teams/newLevel";
import { SCENE_LOOKS } from "../theme";
import { treePicture } from "../tree/treeArt";

/** Whose browser it is, as far as it decides what they will see next. */
export interface Viewer {
  /** Only an account's rewards wait for it, wrapped, and only it has puzzles. */
  readonly hasAccount: boolean;
  /** Teams comes ahead: it is switched on, it is known what team they have, and it is no phone. */
  readonly hasTeams: boolean;
  /** Their team; undefined: they are in none. */
  readonly team: TeamAhead | undefined;
  /** The league comes ahead: they have an account, and it is switched on. */
  readonly hasLeague: boolean;
  /** Their level in it; undefined: not known. */
  readonly leagueLevel: number | undefined;
  /** What the stylesheet draws the hall of Teams with (`hallPictures`). */
  readonly hall: readonly string[];
  /** What the player wears; a guest wears nothing. */
  readonly worn: PublicLoadout;
  /** The sound pack they wear. */
  readonly sound: string | undefined;
  readonly season: SeasonId | undefined;
  /** What the stylesheet draws at the tables (`drawnPictures`). */
  readonly drawn: readonly string[];
  /** Pictures move in it (`picturesMove`). */
  readonly moves: boolean;
  /** Films play in it (`filmsPlay`). */
  readonly films: boolean;
  /** Held upright: the store shows The Sage small, and still. */
  readonly isPhone: boolean;
}

/** The bosses as they move in the arena, and then at the table. */
const BOSS_CLIPS: readonly string[] = [
  ...BOSSES.flatMap(({ id }) => [bossFigureClip(id, "idle"), bossFigureClip(id, "taunt")]),
  ...BOSSES.flatMap(({ id }) => (["idle", ...BOSS_MOODS] as const).map((mood) => bossFaceClip(id, mood)))
];

/** The pictures that lie on the still picture of a screen, for who has a look on that has some: the standard one and Twilight at the tables, and Crystal Cave, which stands before the rooms too. */
const piecesOf = (drawn: readonly string[]): readonly string[] => [
  ...(["sp-room", "mp-room"] as const).flatMap((screen) => {
    const isDrawn = (folder: string): boolean => drawn.some((path) => path.startsWith(`/assets/backgrounds/${folder}${screen}.svg`));
    return [...(isDrawn("") ? MOTION[screen].pieces.map(({ picture }) => picture) : []), ...(isDrawn("themes/twilight/") ? starPictures(screen) : [])];
  }),
  ...(["sp-room", "mp-room", "mp-lobby"] as const).flatMap((screen) => (drawn.includes(cavePicture(screen)) ? cavePieces(screen) : []))
];

/** What the look of a season or of Crystal Cave leaves on every window, for who has that look on: the scenes that are drawn are then its own. */
const capsOf = (drawn: readonly string[]): readonly string[] =>
  SCENE_LOOKS.map((look) => `/assets/seasons/${look}`).flatMap((folder) => (drawn.some((path) => path.startsWith(`${folder}/`)) ? `${folder}/cap.avif?v=1` : []));

/** The hologram of a team's crest is made of its parts, as the table opens. */
const crestInLight = ({ medallion, crest }: PublicLoadout): readonly string[] => (isCrestHologram(medallion) && crest !== undefined ? wornCrestParts(crest.code) : []);

/** The light in the player's own tiles: they lie in every hand. */
const tilesInLight = ({ material }: PublicLoadout): readonly string[] => (isLivingCrystal(material) ? Object.values(LIVING_PICTURES) : []);

/** Of the frame that lives, for who wears it: how a table shows it at first, and its pieces where it moves. Those of all other frames are brought for everybody. */
const frameInLife = ({ frame }: PublicLoadout, moves: boolean): readonly string[] =>
  isLivingFrame(frame) ? [framePath(frame, 0) ?? [], moves ? LIVING_FRAME_PIECES : []].flat() : [];

const parcelsOf = (hasAccount: boolean, files: EffectFiles): readonly string[] =>
  hasAccount ? [...PARCEL_PICTURES, ...PLACE_SOUNDS.parcel.flatMap((name) => files[name])] : [];

type OfTeams = Pick<Viewer, "hasTeams" | "team" | "hall" | "moves" | "films">;
const FILMS_OF_TEAMS = Object.values(FILMS);

/** The hall, and what stands in it: the team's crystal with the ring round it, and its safe, or without a team the presentation. Of a film where none plays the picture that stands for it. */
function teamsOf({ hasTeams, team, hall, moves, films }: OfTeams): readonly string[] {
  if (!hasTeams) return [];
  if (team !== undefined) return [...hall, crystalPictures(team.level).still, ...(moves && hasGrown(team) ? [crystalPictures(team.known).still] : []), LAMP_LIGHT, SAFE, ...RING.map(({ icon }) => icon.still), ...(films ? [] : ringAhead(team.level).map(({ film }) => film.poster))];
  return [...hall, ...(films ? [] : FILMS_OF_TEAMS.map(({ poster }) => poster))];
}

/** What its window shows, and the sign of every level. */
const LEAGUE_PICTURES: readonly string[] = [...WINDOW_PICTURES, ...LEVELS.map((level) => medalOf(level, "small"))];

const leagueOf = (hasLeague: boolean): readonly string[] => (hasLeague ? LEAGUE_PICTURES : []);

/** The medal of the player's level, and how it turns into the next one. */
function climbOf({ hasLeague, leagueLevel: level, moves }: Pick<Viewer, "hasLeague" | "leagueLevel" | "moves">): readonly string[] {
  if (!hasLeague || level === undefined) return [];
  if (level === LEVELS.length) return [medalOf(level)];
  return [medalOf(level), medalOf(level + 1), ...(moves ? [climbTo(level + 1)] : [])];
}

/** Its growth is shown to them the next time they look at it. */
const hasGrown = ({ level, known }: TeamAhead): boolean => known < level;

/** What is large: it comes after all the rest. */
export const filmsAhead = (viewer: Viewer): readonly string[] => [...climbOf(viewer), ...filmsOfTeams(viewer)];

/**
 * Of Teams: the films of the presentation in the order they are shown in; or the crystal as it has grown since they saw
 * it, as it moves, and then as it grows to its next level. After it comes the ring round it: whoever looks at a film before that asks for it then.
 */
function filmsOfTeams({ hasTeams, team, moves, films }: OfTeams): readonly string[] {
  if (!hasTeams) return [];
  if (team === undefined) return films ? FILMS_OF_TEAMS.map(({ film }) => film) : [];
  return moves ? [...new Set(largeOf(team, films))] : [];
}

function largeOf(team: TeamAhead, films: boolean): readonly string[] {
  const filmsOf = (ring: readonly RingBonus[]): readonly string[] => (films ? ring.flatMap(({ film }) => [film.poster, film.film]) : []);
  // What the new level opens shows its film as soon as the crystal has grown.
  const grown = hasGrown(team) ? [...growthTo(team.level), ...filmsOf(RING.filter(({ bonus }) => bonus.level === team.level))] : [];
  return [...grown, crystalPictures(team.level).loop, ...(team.isNextNear ? nextOf(team.level) : []), ...RING.map(({ icon }) => icon.loop), ...filmsOf(ringAhead(team.level))];
}

const growthTo = (level: number): readonly string[] => [crystalGrowth(level), ...effectFiles(undefined)[soundOf(level)]];
/** It is shown to grow only if the picture this ends in is here as well. */
const nextOf = (level: number): readonly string[] => [crystalPictures(level + 1).still, ...growthTo(level + 1)];

/**
 * The pictures and sounds a player in the lobby is likely to meet next, the nearest first.
 * Every address comes from where the screens take it, so something new is in here by itself.
 *
 * Left out on purpose: the slots (5 MB for one game, which shows its own loading), the music
 * (2 MB, and it plays while it loads), the other themes' backgrounds (seen only by who puts
 * one on) and what only a cup's final shows.
 */
export function assetsAhead({ hasAccount, hasLeague, worn, sound, season, drawn, moves, isPhone, ...viewer }: Viewer): readonly string[] {
  const wornPictures = Object.values(worn).flatMap((id) => (typeof id === "string" ? (artPath(id) ?? []) : []));
  const onSale = onShow(SHOP_ITEMS, { season, owned: null, pickedId: undefined });
  const badges = Array.from({ length: RANKED_BADGE_LIMIT }, (_, place) => rankToBadge(place + 1)).flatMap((badge) => (badge === null ? [] : badgeAssetPath(badge)));
  const files = effectFiles(sound);
  const paths = [
    // A table: its cloth, the player's own things, and what the others may wear.
    ...drawn,
    ...piecesOf(drawn),
    ...capsOf(drawn),
    ...wornPictures,
    ...crestInLight(worn),
    ...tilesInLight(worn),
    ...frameInLife(worn, moves),
    ...AVATAR_IDS.map(avatarFilePath),
    ...SMALL_FRAME_PATHS,
    ...artPathsOf("back"),
    ...POT_CHEST_TIERS.map(({ src }) => src),
    ...WINNER_GIFS,
    // The daily rewards.
    ...WHEEL_PICTURES,
    // What a tree begins with; its later steps come with the window.
    ...(["acorn", "step-1", "fruit"] as const).map((name) => treePicture(name).src),
    ...(hasAccount ? PUZZLE_PICTURES : []),
    // A reward that waits in the lobby: any of the wrappings, and all of its sounds.
    ...parcelsOf(hasAccount, files),
    ...teamsOf({ ...viewer, moves }),
    ...leagueOf(hasLeague),
    // The player's card and the leaderboard.
    ...TROPHY_IDS.flatMap((id) => artPath(id) ?? []),
    ...badges,
    // The store, tab by tab.
    SPINNING_COIN,
    COIN_PICTURE,
    ...SHOP_TABS.map(({ id }) => tabArtPath(id)),
    ...(season === undefined ? [] : [clubScenePath(season)]),
    ...SHOP_TABS.flatMap(({ sections }) => sections.flatMap(({ kind }) => onSale.filter((item) => item.kind === kind).flatMap((item) => cardPicture(kind, item)?.src ?? []))),
    ...onSale.filter((item) => item.kind === "theme").map((item) => themeArt(item.id).table.src),
    // The Boss Arena.
    ...artPathsOf("boss"),
    ...Object.values(BOSS_FACES),
    ...artPathsOf("ticket"),
    ...(moves ? BOSS_CLIPS : []),
    // What players send each other.
    ...Object.values(STICKER_PACKS).flat().map(stickerPath),
    ...artPathsOf("gift"),
    ...TABLE_SOUNDS.flatMap((name) => files[name]),
    ...(moves && !isPhone ? onSale.filter((item) => item.kind === "bot_assistant").map((item) => sageLoopPath(item.id)) : [])
  ];
  return [...new Set(paths)];
}
