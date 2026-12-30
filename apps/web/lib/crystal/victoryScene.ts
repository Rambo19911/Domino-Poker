import type { Point } from "../slam/geometry";
import { isOpenTile, playersOn, tilesOn } from "../slam/tableTiles";
import type { BuiltScene, BuiltStage } from "../victory/effects/victoryFx";
import { quiet } from "./motion";
import { Motions } from "./motions";
import { light } from "./parts";
import { crestPart, crownParts, float, riseCrest, riseCrown, shower, tell, type Crown } from "./victoryCrown";
import { freeze, iceParts, lightUp, scatter, SHARES, shatter, type Frozen } from "./victoryIce";
import { AT, extentOf, type Extent } from "./victoryTimes";

/**
 * Crystal Victory: frost runs from the winner's place over the whole table; it is silent; the ice cracks from the middle and
 * breaks into more than a hundred plates, which fly past the viewer; and out of the light rises the crest of the winner's
 * team on a crown of crystals, with the winner in its gold.
 */
export function buildVictory(on: BuiltStage): BuiltScene {
  const { scene, table, motion } = on;
  const [stage, words] = [".icyStage", ".victoryWords"].map((part) => scene.querySelector<HTMLElement>(part)!) as [HTMLElement, HTMLElement];
  const face = stage.firstElementChild as HTMLElement;
  const crown = crownParts();
  const ground = light("icyGround");
  scene.prepend(ground);
  face.before(...crown.rays, crown.glow, crown.afloat, crown.behind, crown.front);
  face.after(...crown.rings, crown.gold);

  const motions = new Motions();
  const lies = lay(scene, stage);
  const rest = restOf(table?.stage ?? null);
  const ice = motion === "none" ? [] : play({ motions, on, crown, lastAct: { ground, stage, words, face }, lies, onCovered: rest.begin });
  return {
    showCrest: (address) => {
      const crest = crestPart(address);
      crown.front.before(crest);
      if (motion !== "none") riseCrest(motions, crest, Math.max(AT.crest + 20, motions.now));
    },
    fit: () => void lay(scene, stage),
    leave: rest.end,
    end: () => {
      motions.stop();
      quiet(scene);
      rest.end();
      stage.replaceChildren(face);
      for (const part of [ground, ...ice]) part.remove();
      for (const part of [stage, words]) part.style.visibility = "";
    }
  };
}

/** Says to the stylesheet how large all of it is; it is asked again when the picture has another size. */
function lay(scene: HTMLElement, stage: HTMLElement): Extent {
  // The stage is a thousand of the effect's units wide.
  const unit = Number.parseFloat(getComputedStyle(stage).width) / 1000 || 1;
  const lies = extentOf({ wide: scene.offsetWidth, high: scene.offsetHeight }, unit);
  const said = { "--icy-unit": String(unit), "--icy-pane": String(lies.pane), "--icy-turn": lies.isUpright ? "90deg" : "0deg" };
  for (const [name, value] of Object.entries(said)) scene.style.setProperty(name, value);
  return lies;
}

interface Played {
  readonly motions: Motions;
  readonly on: BuiltStage;
  readonly crown: Crown;
  readonly lastAct: Readonly<Record<"ground" | "stage" | "words" | "face", HTMLElement>>;
  readonly lies: Extent;
  /** From now on nothing of the table is seen. */
  readonly onCovered: () => void;
}

/** All four acts, each made while the one before is looked at. Gives what of it lies in the scene. */
function play({ motions, on: { scene, table, motion }, crown, lastAct: { ground, stage, words, face }, lies, onCovered }: Played): readonly HTMLElement[] {
  const { seat, frozen } = table === null ? NO_TABLE : tableUnder(scene, table);
  // Where nobody sits, as in the store, the frost comes from below.
  const from = seat ?? { x: lies.wide / 2, y: lies.high };
  const ice = iceParts(lies, from);
  const hidden = [ground, stage, words];
  for (const part of hidden) part.style.visibility = "hidden";
  scene.prepend(ice.dim, ice.below);
  scene.append(ice.front, ice.growing, ice.plates, ice.air, ice.flash);

  freeze(motions, ice, lies, from, frozen);
  motions.later(100, () => lightUp(motions, ice, lies, motion === "steady" ? null : scene));
  for (let share = 0; share < SHARES; share++) motions.later(120 + share * 70, () => shatter(motions, ice, lies, share));
  motions.later(480, () => scatter(motions, ice, lies));
  motions.later(560, () => {
    for (const part of hidden) part.style.visibility = "";
    const covers = motions.plays(ground, [{ opacity: 0 }, { opacity: 1 }], AT.breaks - 60, 130);
    covers?.finished.then(onCovered, () => undefined);
    riseCrown(motions, crown, face);
    tell(motions, crown, words);
  });
  motions.later(660, () => shower(motions, crown, lies));
  motions.later(740, () => float(motions, crown, lies));
  return [ice.dim, ice.below, ice.front, ice.growing, ice.plates, ice.air, ice.flash];
}

interface Under {
  readonly seat: Point | undefined;
  readonly frozen: readonly Frozen[];
}

const NO_TABLE: Under = { seat: undefined, frozen: [] };
/** A lid of frost fits a face so many pixels wide, and a coat a tile. */
const [FACE, TILE] = [150, 80];

/** Where the winner sits, and what freezes by itself: every face, and every tile that lies open. */
function tableUnder(scene: HTMLElement, { stage, winner }: NonNullable<BuiltStage["table"]>): Under {
  const corner = scene.getBoundingClientRect();
  const placeOf = (part: HTMLElement) => {
    const { left, top, width, height } = part.getBoundingClientRect();
    return { at: { x: left + width / 2 - corner.left, y: top + height / 2 - corner.top }, width, height };
  };
  const { trick, others } = tilesOn(stage);
  return {
    seat: winner && placeOf(winner).at,
    frozen: [
      ...playersOn(stage).map(placeOf).map(({ at, width }): Frozen => ({ kind: "lid", at, size: width / FACE, isLying: false })),
      ...[...trick, ...others.filter(isOpenTile)].map(placeOf).map(({ at, width, height }): Frozen => ({ kind: "coat", at, size: Math.min(width, height) / TILE, isLying: width > height }))
    ]
  };
}

/** Under the last act nobody sees the table, but what is worn there would be moved and painted all the same: it rests, and is drawn again before the winner goes. */
function restOf(table: HTMLElement | null): { readonly begin: () => void; readonly end: () => void } {
  let isOver = false;
  const setSeen = (value: string): void => void table?.style.setProperty("content-visibility", value);
  return {
    begin: () => {
      if (!isOver) setSeen("hidden");
    },
    end: () => {
      isOver = true;
      setSeen("");
    }
  };
}
