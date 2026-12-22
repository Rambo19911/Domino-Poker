import type { DominoTile } from "@domino-poker/core";
import { STORE_CATALOG } from "@domino-poker/shared";
import { notFound } from "next/navigation";
import type { CSSProperties, ReactNode } from "react";

import { DominoTileView } from "../../../components/DominoTileView";
import { isThemeId } from "../../../lib/theme";
import type { TileChoice } from "../../../lib/tileLook";
import styles from "./tile-looks.module.css";

// Every material in every state, at the size of the computer's table and of the phone's, and
// a hand of each as it lies on the table: to judge them by eye, and for
// tests/e2e/tile-looks.spec.ts to measure. `?theme=rain` puts the page in a theme and
// `?room=mp` in the room with other players: each of them has an accent of its own.

/** One of the store's, and first the tile nobody has chosen anything for. */
const LOOKS: readonly { readonly name: string; readonly look: TileChoice }[] = [
  { name: "Standard", look: {} },
  ...STORE_CATALOG.filter(({ kind }) => kind === "tile_material").map(({ id, name }) => ({ name, look: { material: id } }))
];

interface Shown {
  readonly tile: DominoTile;
  readonly isPlayable?: boolean;
  readonly isPicked?: boolean;
  readonly isWaiting?: boolean;
}

/** The same tile once open and once off: the difference is then the state alone. */
const STATES: readonly (Shown & { readonly name: string })[] = [
  { name: "plain", tile: { side1: 5, side2: 3 } },
  { name: "trump", tile: { side1: 1, side2: 6 } },
  { name: "ace", tile: { side1: 6, side2: 6 } },
  { name: "off", tile: { side1: 5, side2: 3 }, isPlayable: false },
  { name: "wait", tile: { side1: 5, side2: 3 }, isPlayable: false, isWaiting: true },
  { name: "pick", tile: { side1: 4, side2: 2 }, isPicked: true }
];

/** Trumps and aces may be played, the rest may not; one is the advised one. */
const HAND: readonly Shown[] = [
  { tile: { side1: 1, side2: 1 } },
  { tile: { side1: 6, side2: 6 }, isPicked: true },
  { tile: { side1: 6, side2: 5 }, isPlayable: false },
  { tile: { side1: 3, side2: 3 } },
  { tile: { side1: 5, side2: 3 }, isPlayable: false },
  { tile: { side1: 4, side2: 2 }, isPlayable: false },
  { tile: { side1: 1, side2: 5 } }
];

/** A tile as the player's own hand holds it, with the hand's glow. */
function Held({ shown, look, phone, left = 0 }: { readonly shown: Shown; readonly look: TileChoice; readonly phone: boolean; readonly left?: number }) {
  const { isPlayable = true, isPicked = false } = shown;
  const place = phone ? "mpmTile mpmHandTile" : "humanTileButton";
  return (
    <span className={`${place} ${isPlayable ? "valid" : ""} ${isPicked ? "recommended" : ""}`} style={{ left }}>
      <DominoTileView {...shown} look={look} />
    </span>
  );
}

/** A piece of the table: the phone's is drawn large and made smaller, as the game does it. */
function Stage({ phone, tiles, children }: { readonly phone: boolean; readonly tiles: number; readonly children: ReactNode }) {
  return (
    <span className={phone ? styles.phone : styles.computer} style={{ "--tiles": tiles } as CSSProperties}>
      <span className={styles.stage}>{children}</span>
    </span>
  );
}

function Material({ name, look }: { readonly name: string; readonly look: TileChoice }) {
  return (
    <section className={styles.material} data-look={name}>
      <h2>{name}</h2>
      {[false, true].map((phone) => (
        <div key={String(phone)} className={phone ? styles.onPhone : styles.onComputer} data-size={phone ? "phone" : "computer"}>
          <div className={styles.states}>
            {STATES.map(({ name: state, ...shown }) => (
              <figure key={state} data-state={state}>
                <Stage phone={phone} tiles={1}>
                  {/* The standard tile has no glow of its own: the hand gives it. */}
                  {shown.isPicked && look.material === undefined ? (
                    <Held shown={shown} look={look} phone={phone} />
                  ) : (
                    <span className={phone ? "mpmTile mpmTrickTile" : undefined}>
                      <DominoTileView {...shown} look={look} />
                    </span>
                  )}
                </Stage>
                <figcaption>{state}</figcaption>
              </figure>
            ))}
          </div>
          <div className={styles.hand} data-hand>
            <Stage phone={phone} tiles={HAND.length}>
              {HAND.map((shown, at) => (
                <Held key={at} shown={shown} look={look} phone={phone} left={at * (phone ? 144 : 90)} />
              ))}
            </Stage>
          </div>
        </div>
      ))}
    </section>
  );
}

export default async function TileLooksPage({ searchParams }: { readonly searchParams: Promise<{ readonly theme?: string; readonly room?: string }> }) {
  // Before the address is read: the build then makes one plain 404 of it.
  if (process.env.NODE_ENV === "production") notFound();
  const { theme, room } = await searchParams;
  return (
    <div data-theme={isThemeId(theme) ? theme : undefined} data-theme-motion="static">
      <main className={`gameShell ${room === "mp" ? "mpRoomBg" : "spRoomBg"} ${styles.page}`}>
        {LOOKS.map(({ name, look }) => (
          <Material key={name} name={name} look={look} />
        ))}
      </main>
    </div>
  );
}
