"use client";

import { WHEEL_FIELDS, WHEEL_RING } from "@domino-poker/shared";
import type { CSSProperties } from "react";

import { dailyTexts } from "../../lib/daily/texts";
import type { WheelPlace } from "../../lib/daily/wheelView";
import type { Locale } from "../../lib/i18n";
import { COIN_PICTURE } from "../../lib/store/shopArt";
import { formatNumber } from "../../lib/text/format";
import type { TileChoice } from "../../lib/tileLook";
import { ClassicTile } from "../classic/ClassicTile";

const ART = "/assets/daily/wheel";
const FIELD_DEGREES = 360 / WHEEL_FIELDS.length;
const RING_DEGREES = 360 / WHEEL_RING.length;
const TOP_PRIZE = Math.max(...WHEEL_RING);

type Field = (typeof WHEEL_FIELDS)[number];

/** Painted gold on the disc: light words can not be read on it. */
const GOLD: readonly Field["id"][] = ["00", "11"];

const turned = (degrees: number): CSSProperties => ({ transform: `rotate(${degrees}deg)` });

/** The wheel, or its ring, with the field under the pointer. Its words are beside it for a screen reader (`WheelTab`). */
export function WheelScene({ place: { ring, field }, locale, look }: { readonly place: WheelPlace; readonly locale: Locale; readonly look: TileChoice | undefined }) {
  const angle = -(field ?? 0) * (ring ? RING_DEGREES : FIELD_DEGREES);
  return (
    <div className="dailyScene" aria-hidden="true">
      <div className="sceneStage" data-ring={ring || undefined}>
        <div className="wheelTurn" style={turned(angle)}>
          {ring ? <RingFields locale={locale} /> : <DiscFields locale={locale} look={look} />}
          {field === null ? null : <div className="wheelShade" style={turned(-angle)} />}
        </div>
        {/* A peg stands on every border of the disc, so the rim turns with it and not with the ring. */}
        <img className="wheelRim" src={`${ART}/rim.webp`} alt="" style={turned(ring ? 0 : angle)} />
        <img className="wheelHub" src={`${ART}/hub.webp`} alt="" />
        <img className="wheelPointer" src={`${ART}/pointer.webp`} alt="" />
      </div>
    </div>
  );
}

function DiscFields({ locale, look }: { readonly locale: Locale; readonly look: TileChoice | undefined }) {
  return (
    <>
      <img className="wheelDisc" src={`${ART}/disc.webp`} alt="" />
      {WHEEL_FIELDS.map((field, nth) => (
        <div key={field.id} className="wheelPrize" data-gold={GOLD.includes(field.id) || undefined} style={turned(nth * FIELD_DEGREES)}>
          <span className="prizeWords">{fieldWords(field, locale)}</span>
          <FieldPicture field={field} look={look} size={38} />
        </div>
      ))}
    </>
  );
}

function RingFields({ locale }: { readonly locale: Locale }) {
  return (
    <>
      <img className="wheelRing" src={`${ART}/ring.webp`} alt="" />
      {WHEEL_RING.map((coins, nth) => (
        <div key={nth} className="wheelPrize" data-top={coins === TOP_PRIZE || undefined} style={turned(nth * RING_DEGREES)}>
          <span className="prizeWords">{formatNumber(locale, coins)}</span>
        </div>
      ))}
    </>
  );
}

/** What a field pays; 0-0 has the name of the ring. */
export function fieldWords({ kind, coins }: Field, locale: Locale): string {
  return kind === "ring" ? dailyTexts(locale)("wheelRing") : formatNumber(locale, coins);
}

/** A field's tile, in the look its player has bought, or its picture. `size`: the short side of a tile. */
export function FieldPicture({ field: { id }, look, size }: { readonly field: Field; readonly look: TileChoice | undefined; readonly size?: number }) {
  switch (id) {
    case "respin":
    case "chest":
      return <img data-art={id} src={`${ART}/${id}.webp`} alt="" />;
    case "plain1000":
    case "plain2000":
      return <img data-art="coin" src={COIN_PICTURE} alt="" />;
    default:
      return <ClassicTile first={Number(id[0])} second={Number(id[1])} look={look} {...(size === undefined ? {} : { size })} />;
  }
}
