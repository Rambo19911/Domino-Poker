"use client";

import type { Position } from "@domino-poker/core/pyramid";
import { useEffect, useMemo, type CSSProperties, type ReactNode } from "react";

import { DESKTOP, type Rect } from "../../lib/classic/tableLayout";
import type { AppStrings } from "../../lib/i18n";
import { PYRAMID_EMBLEM_SRC } from "../../lib/pyramid/brand";
import { endPlace } from "../../lib/pyramid/endView";
import { hintOf, madeHint, type Hint, type Sum } from "../../lib/pyramid/hint";
import { step, view, type Action, type TableState } from "../../lib/pyramid/table";
import { computerPlaces, phonePlaces, type PhonePlaces, type PyramidPlaces } from "../../lib/pyramid/tableLayout";
import type { PyramidTexts } from "../../lib/pyramid/texts";
import { useTableSounds } from "../../lib/pyramid/useTableSounds";
import { box, Profile, type Person } from "../classic/ClassicSeats";
import { TableShell } from "../classic/ClassicTable";
import { useTableViewport } from "../classic/useTableViewport";
import { HelpIcon } from "../RulesDialog";
import { IconButton } from "../ui/IconButton";
import { Presence } from "../usePresence";
import type { PyramidEndProps } from "./PyramidEnd";
import { Figures, PYRAMID_NAME, PyramidPanel, titleOf, type GameClock, type PanelContent } from "./PyramidPanel";
import { LeavingTile, PyramidTile } from "./PyramidTile";
import { useNews, usePyramidMotion, whereIs } from "./usePyramidMotion";

export interface PyramidTableProps {
  readonly state: TableState;
  readonly act: (action: Action) => void;
  readonly par: number;
  readonly clock: GameClock;
  readonly panel: PanelContent;
  /** `null`: a guest, who has no seat and the standard tiles. */
  readonly me: Person | null;
  readonly t: PyramidTexts;
  readonly labels: AppStrings;
  /** The way to the rules. Without it the button can not be pressed. */
  readonly onHelp?: (() => void) | undefined;
  /** A window over the table, drawn in the table's own colours. */
  readonly over?: ReactNode;
  readonly onLeave: () => void;
  /** The window over the emblem once the end is to be told; `null` before. */
  readonly end?: ((place: PyramidEndProps["place"]) => ReactNode) | null;
}

/** The pyramid's table: it draws the game it is given and sends back what the player does. */
export function PyramidTable({ state, act, par, clock, panel, me, t, labels, onHelp, over, onLeave, end = null }: PyramidTableProps) {
  const viewport = useTableViewport();
  const isPractice = panel.kind === "practice";
  const places = useMemo(
    () => (viewport.phone ? phonePlaces(state.pockets, isPractice, viewport.width, viewport.height) : computerPlaces(state.pockets)),
    [viewport, state.pockets, isPractice]
  );
  const { position } = view(state);
  // Once all is cleared the end's window comes on its own: it would open under the rules and take the keys.
  const help = position.status === "cleared" ? undefined : onHelp;
  const isNews = useNews(state.last);
  useTableSounds(state);
  useTableKeys(state, act);
  const middle = (
    <>
      <img className="pyrEmblem" src={PYRAMID_EMBLEM_SRC} alt="" style={box(places.emblem)} data-shown={position.status === "cleared" || undefined} data-under={end !== null || undefined} />
      <PocketRow state={state} act={act} places={places} t={t} />
      <Tiles state={state} act={act} places={places} me={me} isNews={isNews} t={t} />
      <SumLine nth={state.moves.length} hint={(isNews ? madeHint(state, t) : null) ?? hintOf(state, t)} place={places.sum} />
      <TakeBack state={state} act={act} places={places} t={t} />
    </>
  );
  const windows = (
    <>
      <Presence open={end !== null}>{end?.(endPlace(viewport, places.emblem))}</Presence>
      {over}
    </>
  );
  const figures = { par, parks: position.parks, clock, t };
  if (places.phone) {
    return (
      <TableShell viewport={viewport} at={{ ...DESKTOP, k: places.k, leave: places.leave }} label={PYRAMID_NAME} room="sp" exitLabel={labels.exit} onExit={onLeave} outside={windows}>
        <div className="pyrPhone" style={{ "--tile": `${places.tiles[0]!.w}px`, "--corner": places.corner, "--buttons": places.buttons } as CSSProperties}>
          <PhoneHead content={panel} places={places} t={t} onHelp={help} />
          <Figures {...figures} style={box(places.figures)} />
          {middle}
          {places.newPyramid === null || panel.kind === "day" ? null : (
            <button type="button" className="pyrAct" style={box(places.newPyramid)} onClick={() => panel.onNew(panel.level)}>
              {t("newPyramid")}
            </button>
          )}
        </div>
      </TableShell>
    );
  }
  return (
    <TableShell
      viewport={viewport}
      at={DESKTOP}
      label={PYRAMID_NAME}
      room="sp"
      exitLabel={labels.exit}
      onExit={onLeave}
      outside={
        <>
          <div className="safeControls">
            <IconButton className="gameHelpButton pyrHelp" label={t("howToPlay")} disabled={help === undefined} onClick={help}>
              <HelpIcon />
            </IconButton>
          </div>
          {windows}
        </>
      }
    >
      {middle}
      {me === null ? null : <Profile look={{ person: me, auto: false, isBot: false }} place={places.me} phone={false} active={false} chip={null} count={null} />}
      <PyramidPanel content={panel} place={places.panel} {...figures} />
    </TableShell>
  );
}

/** U, or the key in its place where the letters typed are not Latin ones. */
const isUndoKey = ({ key, code }: KeyboardEvent): boolean => key.toLowerCase() === "u" || (code === "KeyU" && !/^\p{Script=Latin}/u.test(key));

/** Escape lets go of the picked tile and U takes a move back, unless a window is open over the table. */
function useTableKeys(state: TableState, act: (action: Action) => void): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      // The browser's own keys, and one press that is held.
      if (event.ctrlKey || event.metaKey || event.altKey || event.repeat || document.querySelector('[aria-modal="true"]') !== null) {
        return;
      }
      if (event.key === "Escape" && state.picked !== null) {
        // Not the way out of the table too.
        event.preventDefault();
        act({ kind: "unpick" });
      } else if (isUndoKey(event)) {
        act({ kind: "undo" });
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [state, act]);
}

/** The side panel's heading and the way to the rules; the shell adds the way out. */
function PhoneHead({ content, places, t, onHelp }: { readonly content: PanelContent; readonly places: PhonePlaces; readonly t: PyramidTexts; readonly onHelp: PyramidTableProps["onHelp"] }) {
  const [title, about] = titleOf(content, t);
  return (
    <>
      <div className="pyrTitle" style={box(places.title)}>
        {title} <small>{about}</small>
      </div>
      <button type="button" className="mpmLeaveButton classicLeave" style={box(places.help)} aria-label={t("howToPlay")} disabled={onHelp === undefined} onClick={onHelp}>
        <HelpIcon />
      </button>
    </>
  );
}

interface PartProps {
  readonly state: TableState;
  readonly act: (action: Action) => void;
  readonly places: PyramidPlaces;
  readonly t: PyramidTexts;
}

function PocketRow({ state, act, places, t }: PartProps) {
  const { position, ready } = view(state);
  return (
    <>
      {position.slots.map((parked, nth) => (
        <button
          key={nth}
          type="button"
          className="pyrPocket"
          style={box(places.pockets[nth]!)}
          aria-label={t(parked === null ? "emptyPocket" : "usedPocket")}
          data-ready={nth === ready || undefined}
          disabled={ready === null || parked !== null}
          onClick={() => act({ kind: "pocket" })}
        />
      ))}
      {places.phone ? null : (
        <div className="pyrPocketsName" style={box(places.pocketsWord)}>
          {t(state.pockets === 1 ? "pocketWord" : "pocketsWord")}
        </div>
      )}
    </>
  );
}

/** 0-0 and 6-6, as the table itself treats them: one touch, and they go. */
function goesAlone(state: TableState, at: Position): boolean {
  return step({ ...state, picked: null }, { kind: "touch", at }).last?.kind === "alone";
}

/** `isNews`: what the last action did is still shown. */
function Tiles({ state, act, places, me, isNews, t }: PartProps & { readonly me: Person | null; readonly isNews: boolean }) {
  const { position, picked, partners, covered } = view(state);
  const { elements, gone, forget } = usePyramidMotion(state, places);
  const tiles = state.deal.map((tile, at) => {
    const where = whereIs(position, at, places);
    return where === null ? null : (
      <PyramidTile
        key={at}
        ref={(element) => {
          elements.current[at] = element;
        }}
        tile={tile}
        {...where}
        alone={goesAlone(state, at)}
        picked={at === picked}
        lit={partners.includes(at)}
        blocks={(isNews && covered?.by.includes(at)) ?? false}
        look={me?.loadout}
        t={t}
        onTouch={() => act({ kind: "touch", at })}
      />
    );
  });
  return (
    <>
      {tiles}
      {gone.map((one) => (
        <LeavingTile key={one.at} gone={one} look={me?.loadout} onEnd={forget} />
      ))}
    </>
  );
}

/** `nth`: how many moves there were. A sum made right after another one is a new one. */
function SumLine({ hint, nth, place }: { readonly hint: Hint | null; readonly nth: number; readonly place: Rect }) {
  return (
    <div className="pyrSum" style={box(place)} data-kind={hint?.kind} role="status">
      {hint === null || hint.line === null ? null : <b key={nth}>{typeof hint.line === "string" ? hint.line : <SumText {...hint.line} />}</b>}
      {hint === null || hint.words === null ? null : <small>{hint.words}</small>}
    </div>
  );
}

function SumText({ first, second, make }: Sum) {
  return (
    <>
      {first} + <i>{second}</i> = {make}
    </>
  );
}

function TakeBack({ state, act, places, t }: PartProps) {
  const isStuck = view(state).position.status === "stuck";
  // The table answers with the very same state where there is nothing to take back.
  const button = (kind: "undo" | "startOver") => ({ type: "button", className: "pyrAct", style: box(places[kind]), disabled: step(state, { kind }) === state, onClick: () => act({ kind }) }) as const;
  return (
    <>
      <button {...button("undo")} data-now={isStuck || undefined}>
        {t("undo")}
      </button>
      <button {...button("startOver")}>{t("startOver")}</button>
    </>
  );
}
