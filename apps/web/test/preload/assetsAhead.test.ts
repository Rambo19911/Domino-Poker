import { CRYSTAL_BONUSES, loadoutPlace } from "@domino-poker/shared";
import { existsSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { assetsAhead, type Viewer } from "../../lib/preload/assetsAhead";
import { PARCEL_PICTURES } from "../../lib/parcels/parcelFiles";
import { cardPicture } from "../../lib/store/shopArt";
import { SHOP_ITEMS } from "../../lib/store/shopTabs";

const GUEST: Viewer = { hasAccount: false, hasTeams: false, team: undefined, hasLeague: false, leagueLevel: undefined, hall: [], moves: true, films: true, isPhone: false, worn: {}, sound: undefined, season: undefined, drawn: ["/assets/backgrounds/themes/rain/sp-room.svg?v=1"] };
const first = (paths: readonly string[], part: string): number => {
  const at = paths.findIndex((path) => path.includes(part));
  expect(at, part).toBeGreaterThanOrEqual(0);
  return at;
};

describe("what is loaded ahead", () => {
  it("is there, each file once", () => {
    const paths = (["winter", "spring", "summer", "autumn"] as const).flatMap((season) => assetsAhead({ ...GUEST, season, sound: "sound.wood" }));
    for (const path of paths) expect(existsSync(new URL(`../../public${path.split("?")[0]}`, import.meta.url)), path).toBe(true);
    const one = assetsAhead(GUEST);
    expect(new Set(one).size).toBe(one.length);
  });

  it("goes from the table and what the player wears to the store, the bosses, what players send, and the sounds", () => {
    const paths = assetsAhead({ ...GUEST, worn: { back: "back.royal-velvet", banner: "banner.aurora", crest: { code: "1-11-1-1-2-1-v1", setting: 5 } }, sound: "sound.wood" });
    expect(paths.slice(0, 3)).toEqual(["/assets/backgrounds/themes/rain/sp-room.svg?v=1", "/assets/shop/back/royal-velvet.svg", "/assets/shop/banner/aurora.webp"]);
    const order = ["/avatars/", "/trophy/", "/tab/", "/boss/", "/sticker/", "/gift/", "/sound/wood/"].map((part) => first(paths, part));
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it("has, after a table's picture, the pictures that lie on it: the table is seen whole at once", () => {
    const pieces = (...drawn: string[]) => assetsAhead({ ...GUEST, drawn }).slice(drawn.length, drawn.length + 9).filter((path) => path.startsWith("/assets/backgrounds/"));
    expect(pieces("/assets/backgrounds/sp-room.svg?v=2")).toEqual(["glow", "front", "tile-1", "tile-2"].map((piece) => `/assets/backgrounds/sp-room-${piece}.svg?v=1`));
    expect(pieces("/assets/backgrounds/sp-room.svg?v=2", "/assets/backgrounds/mp-room.svg?v=2")).toHaveLength(9);
    expect(pieces("/assets/backgrounds/themes/twilight/mp-room.svg?v=2")).toEqual([1, 2, 3].map((nth) => `/assets/backgrounds/themes/twilight/mp-room-stars-${nth}.svg?v=1`));
    expect(pieces("/assets/backgrounds/themes/bubbles/mp-room.svg?v=2")).toEqual([]);
    expect(pieces("/assets/seasons/winter/sp-room.avif?v=1")).toEqual([]);
  });

  it("has for who wears Crystal Cave what stands before its scenes, and what lies on its windows; for nobody else a single file of it", () => {
    const FOLDER = "/assets/seasons/crystal-cave";
    const wide = ["sp-room", "mp-room", "mp-lobby"].map((screen) => `${FOLDER}/${screen}.avif?v=1`);
    const cave = (viewer: Partial<Viewer>) => assetsAhead({ ...GUEST, hasAccount: true, hasTeams: true, ...viewer }).filter((path) => path.includes("crystal-cave"));
    const layers = ["mp-lobby-left", "mp-lobby-right", "mp-lobby-boat", "mp-lobby-near-right", "drift-1", "drift-2", "sp-room-ring", "sp-room-near-left", "sp-room-near-right", "mp-room-left", "mp-room-right", "mp-room-near-right"];
    const ahead = cave({ drawn: wide });
    expect(ahead).toHaveLength(wide.length + layers.length + 1);
    expect(ahead).toEqual(expect.arrayContaining([...wide, `${FOLDER}/cap.avif?v=1`, ...layers.map((name) => `${FOLDER}/${name}.avif?v=1`)]));
    for (const path of ahead) expect(existsSync(new URL(`../../public${path.split("?")[0]}`, import.meta.url)), path).toBe(true);
    // In a window that is higher than wide a screen of it is one picture.
    const upright = wide.map((path) => path.replace(".avif", "-phone.avif"));
    expect(cave({ drawn: upright })).toEqual([...upright, `${FOLDER}/cap.avif?v=1`]);
    // Its picture in the ring round the team's crystal is that of a bonus, not of the look.
    for (const drawn of [GUEST.drawn, ["/assets/seasons/winter/sp-room.avif?v=1"], ["/assets/backgrounds/sp-room.svg?v=2"]]) expect(cave({ drawn }).filter((path) => path.startsWith(FOLDER) || path.startsWith("/assets/decor/")), drawn[0]).toEqual([]);
  });

  it("has, after the scenes of the season's look that is on, what lies on its windows: the first one opens with it", () => {
    const scenes = ["/assets/seasons/winter/sp-room.avif?v=1", "/assets/seasons/winter/mp-room.avif?v=1"];
    const cap = "/assets/seasons/winter/cap.avif?v=1";
    expect(assetsAhead({ ...GUEST, drawn: scenes }).slice(0, 3)).toEqual([...scenes, cap]);
    // Not for who only sees the season's snow, or its look in the Store.
    expect(assetsAhead({ ...GUEST, season: "winter" })).not.toContain(cap);
  });

  it("has the picture of everything the store shows now, and nothing of another season", () => {
    const paths = assetsAhead(GUEST);
    for (const item of SHOP_ITEMS) {
      const picture = cardPicture(item.kind, item)?.src;
      // What bots wear at a table comes with the table, whatever the season.
      if (picture === undefined || item.kind === "avatar_frame" || item.kind === "tile_back") continue;
      expect(paths.includes(picture), item.id).toBe(item.season === undefined);
    }
  });

  it("brings the parts of the crest for who wears it in light: a table makes its picture of them as it opens", () => {
    const crest = { code: "2-1-4-1-9-6-v1", setting: 0 } as const;
    const partsIn = (medallion: string | undefined, worn: object = { crest }) => assetsAhead({ ...GUEST, worn: { ...(medallion ? { medallion } : {}), ...worn } }).filter((path) => path.startsWith("/assets/teams/crest/"));
    const parts = partsIn("reward.emblem.crest-hologram");
    expect(parts.length).toBeGreaterThanOrEqual(5);
    for (const part of ["round", "tile", "laurel"]) expect(parts.some((path) => path.includes(part)), part).toBe(true);
    expect([partsIn("emblem.owl"), partsIn(undefined), partsIn("reward.emblem.crest-hologram", {}), partsIn("reward.emblem.crest-hologram", { crest: { ...crest, code: "x" } })]).toEqual([[], [], [], []]);
  });

  it("brings the light of Living Crystal for who wears it, and for nobody else", () => {
    const partsIn = (material: string | undefined) => assetsAhead({ ...GUEST, worn: material === undefined ? {} : { material } }).filter((path) => path.includes("living-crystal"));
    expect(partsIn("reward.mat.living-crystal")).toEqual(["", "-far", "-veil", "-near", "-gather", "-glass", "-face"].map((part) => `/assets/shop/material/living-crystal${part}.webp`));
    expect([partsIn("mat.crystal"), partsIn(undefined)]).toEqual([[], []]);
  });

  it("brings Living Frame for who wears it, as the lobby and the tables draw it, and for nobody else", () => {
    const partsIn = (frame: string | undefined, more: Partial<Viewer> = {}) => assetsAhead({ ...GUEST, worn: frame === undefined ? {} : { frame }, ...more }).filter((path) => path.includes("/frame/living"));
    expect(partsIn("reward.frame.living").sort()).toEqual(["-192", "-pieces", ""].map((part) => `/assets/shop/frame/living${part}.webp`));
    // It stands still for who wants less motion.
    expect(partsIn("reward.frame.living", { moves: false })).toEqual(["/assets/shop/frame/living.webp", "/assets/shop/frame/living-192.webp"]);
    expect([partsIn("frame.open-house"), partsIn(undefined)]).toEqual([[], []]);
  });

  it("has no still picture of what a team's crystal opens, not even for who wears it all: the lobby shows none of them", () => {
    const worn = Object.fromEntries(CRYSTAL_BONUSES.flatMap(({ kind, id }) => (loadoutPlace(kind) === undefined ? [] : [[loadoutPlace(kind), id]])));
    expect(Object.keys(worn)).toHaveLength(9);
    expect(assetsAhead({ ...GUEST, worn, hasAccount: true }).filter((path) => path.includes("/bonus/"))).toEqual([]);
  });

  it("has the moving pictures after the still ones of the same place, and only where they are shown", () => {
    const live = (viewer: Viewer) => assetsAhead(viewer).filter((path) => path.startsWith("/assets/live/"));
    const paths = assetsAhead(GUEST);
    expect(first(paths, "/live/boss/")).toBeGreaterThan(first(paths, "/boss/raider-face.webp"));
    expect(live(GUEST).filter((path) => path.includes("/sage/"))).toHaveLength(5);
    expect(live({ ...GUEST, isPhone: true }).filter((path) => path.includes("/sage/"))).toEqual([]);
    expect(live({ ...GUEST, isPhone: true }).length).toBeGreaterThan(20);
    expect(live({ ...GUEST, moves: false })).toEqual([]);
  });

  it("has every picture of the Daily Wheel before the store: it is a press away from the lobby, and turns at once", () => {
    const paths = assetsAhead(GUEST);
    const wheel = readdirSync(new URL("../../public/assets/daily/wheel", import.meta.url)).map((file) => `/assets/daily/wheel/${file}`);
    expect(wheel).toHaveLength(7);
    for (const picture of wheel) expect(first(paths, picture), picture).toBeLessThan(first(paths, "/tab/"));
  });

  it("has what a tree begins with before the store too; the later steps come with the window", () => {
    const paths = assetsAhead(GUEST);
    const tree = paths.filter((path) => path.startsWith("/assets/daily/tree/"));
    expect([...tree].sort()).toEqual(["acorn", "fruit", "step-1"].map((name) => `/assets/daily/tree/${name}.webp`));
    for (const picture of tree) expect(first(paths, picture), picture).toBeLessThan(first(paths, "/tab/"));
  });

  it("has every wrapping and its sounds for who has an account, after the daily rewards and before the store; a guest never gets one", () => {
    const paths = assetsAhead({ ...GUEST, hasAccount: true });
    const sounds = ["charge", "small", "club", "casket", "egg"].map((name) => `/assets/sounds/parcel_${name}.mp3`);
    const files = readdirSync(new URL("../../public/assets/parcels", import.meta.url)).map((file) => `/assets/parcels/${file}`);
    expect([...PARCEL_PICTURES].sort()).toEqual(files.sort());
    for (const path of [...files, ...sounds]) {
      expect(first(paths, path), path).toBeGreaterThan(first(paths, "/daily/tree/"));
      expect(first(paths, path), path).toBeLessThan(first(paths, "/tab/"));
    }
    expect(assetsAhead(GUEST).filter((path) => path.includes("parcel"))).toEqual([]);
  });

  it("leaves out the slots and the music", () => {
    expect(assetsAhead(GUEST).filter((path) => path.includes("/slots/") || path.includes("music"))).toEqual([]);
  });
});
