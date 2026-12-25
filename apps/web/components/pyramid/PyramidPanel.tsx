import { LEVELS, type Level } from "@domino-poker/core/pyramid";
import type { PublicKey, PyramidRow } from "@domino-poker/shared";
import { useEffect, useState, type CSSProperties } from "react";

import { avatarUrl } from "../../lib/auth/avatarUrl";
import { accountOf } from "../../lib/profile/player";
import { clockText } from "../../lib/pyramid/hint";
import type { ComputerPlaces } from "../../lib/pyramid/tableLayout";
import type { PyramidTexts } from "../../lib/pyramid/texts";
import { PlayerAvatar } from "../PlayerAvatar";
import { PlayerName } from "../PlayerName";
import { usePlayerOpener } from "../profile/PlayerWindows";

/** A name: the same in every language. */
export const PYRAMID_NAME = "Daily Pyramid";

/** Runs from `since`, by this device's clock, or stands at what the game took. */
export type GameClock = { readonly since: number } | { readonly ms: number };

export type PanelContent =
  | {
      readonly kind: "day";
      /** Which day's pyramid it is, or what this game of it is. */
      readonly about: string;
      /** The best of the day, as they are to be shown. */
      readonly rows: readonly PyramidRow[];
      /** Whose row is marked; `null`: a guest. */
      readonly own: PublicKey | null;
    }
  | { readonly kind: "practice"; readonly level: Level; readonly onNew: (level: Level) => void };

/** Which pyramid it is, and what of it. */
export function titleOf(content: PanelContent, t: PyramidTexts): readonly [title: string, about: string] {
  return content.kind === "day" ? [PYRAMID_NAME, content.about] : [t("practice"), t(content.level)];
}

export function PyramidPanel({ content, place, t, ...figures }: Omit<FiguresProps, "style"> & {
  readonly content: PanelContent;
  readonly place: ComputerPlaces["panel"];
}) {
  const [title, about] = titleOf(content, t);
  return (
    <aside className="classicPanel" data-frame="corners" style={{ left: place.x, top: place.y, width: place.w }} aria-label={title}>
      <header>
        <b>{title}</b>
        <span>{about}</span>
      </header>
      <Figures {...figures} t={t} />
      {content.kind === "day" ? <BestOfDay rows={content.rows} own={content.own} t={t} /> : <Practice level={content.level} onNew={content.onNew} t={t} />}
    </aside>
  );
}

interface FiguresProps {
  readonly par: number;
  readonly parks: number;
  readonly clock: GameClock;
  readonly t: PyramidTexts;
  /** Its place on a phone, where it stands on the table itself. */
  readonly style?: CSSProperties;
}

export function Figures({ par, parks, clock, t, style }: FiguresProps) {
  return (
    <div className="pyrFigures" style={style}>
      <span>
        <b>{par}</b>
        {t("par")}
      </span>
      <span>
        <b>{parks}</b>
        {t("parks")}
      </span>
      <span>
        <b>{"ms" in clock ? clockText(clock.ms) : <RunningClock since={clock.since} />}</b>
        {t("time")}
      </span>
    </div>
  );
}

/** Drawn again by itself, when its second changes: nothing around it is. */
function RunningClock({ since }: { readonly since: number }) {
  const [ms, setMs] = useState(() => Date.now() - since);
  useEffect(() => {
    let timer: number | undefined;
    const tick = (): void => {
      const passed = Date.now() - since;
      setMs(passed);
      timer = window.setTimeout(tick, 1000 - (passed % 1000));
    };
    tick();
    return () => window.clearTimeout(timer);
  }, [since]);
  return clockText(ms);
}

export function BestOfDay({ rows, own, t }: { readonly rows: readonly PyramidRow[]; readonly own: PublicKey | null; readonly t: PyramidTexts }) {
  return (
    <>
      <h3>{t("best")}</h3>
      {rows.length === 0 ? (
        <p className="pyrEmpty">{t("bestEmpty")}</p>
      ) : (
        <>
          <div className="pyrListHead" aria-hidden="true">
            <span>{t("headParks")}</span>
            <span>{t("headTime")}</span>
          </div>
          <ol className="pyrList">
            {rows.map((row) => (
              <BestRow key={row.publicKey} row={row} mine={row.publicKey === own} />
            ))}
          </ol>
        </>
      )}
    </>
  );
}

function BestRow({ row, mine }: { readonly row: PyramidRow; readonly mine: boolean }) {
  const { place, publicKey, username, avatar, loadout, parks, timeMs } = row;
  const avatarSrc = avatarUrl(avatar);
  const opener = usePlayerOpener()(accountOf(publicKey, { name: username, avatarSrc, loadout }));
  return (
    <li className={mine ? "me" : undefined}>
      <span>{place}</span>
      <PlayerAvatar place="leaderboard" src={avatarSrc} loadout={loadout} {...opener} />
      <PlayerName variant="compact" loadout={loadout} className="lbName" title={username}>
        {username}
      </PlayerName>
      <span>{parks}</span>
      <span>{clockText(timeMs)}</span>
    </li>
  );
}

/** From the easiest. */
const LEVEL_ORDER = Object.keys(LEVELS) as readonly Level[];

function Practice({ level, onNew, t }: { readonly level: Level; readonly onNew: (level: Level) => void; readonly t: PyramidTexts }) {
  return (
    <div className="pyrPractice">
      <div className="classicChoice" role="group" aria-label={t("practice")}>
        {LEVEL_ORDER.map((one) => (
          <button key={one} type="button" aria-pressed={one === level} onClick={() => onNew(one)}>
            {t(one)}
          </button>
        ))}
      </div>
      <button type="button" className="pyrAct" onClick={() => onNew(level)}>
        {t("newPyramid")}
      </button>
    </div>
  );
}
