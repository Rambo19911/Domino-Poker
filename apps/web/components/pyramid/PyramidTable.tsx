"use client";

import type { Position, PyramidPosition } from "@domino-poker/core/pyramid";
import { useMemo, type CSSProperties } from "react";

import { DESKTOP, type Rect } from "../../lib/classic/tableLayout";
import type { AppStrings } from "../../lib/i18n";
import { hintOf, type Hint, type Sum } from "../../lib/pyramid/hint";
import { step, view, type Action, type TableState } from "../../lib/pyramid/table";
import { computerPlaces, phonePlaces, type PhonePlaces, type PyramidPlaces } from "../../lib/pyramid/tableLayout";
import type { PyramidTexts } from "../../lib/pyramid/texts";
import { box, Profile, type Person } from "../classic/ClassicSeats";
import { TableShell } from "../classic/ClassicTable";
import { useTableViewport } from "../classic/useTableViewport";
import { HelpIcon } from "../RulesDialog";
import { IconButton } from "../ui/IconButton";
import { Figures, PYRAMID_NAME, PyramidPanel, titleOf, type GameClock, type PanelContent } from "./PyramidPanel";
import { PyramidTile, type PyramidTileProps } from "./PyramidTile";

const EMBLEM_SRC = "/assets/images/daily-pyramid.webp";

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
  readonly onHelp: () => void;
  readonly onLeave: () => void;
}

/** The pyramid's table: it draws the game it is given and sends back what the player does. */
export function PyramidTable({ state, act, par, clock, panel, me, t, labels, onHelp, onLeave }: PyramidTableProps) {
  const viewport = useTableViewport();
  const isPractice = panel.kind === "practice";
  const places = useMemo(
    () => (viewport.phone ? phonePlaces(state.pockets, isPractice, viewport.width, viewport.height) : computerPlaces(state.pockets)),
    [viewport, state.pockets, isPractice]
  );
  const { position } = view(state);
  const middle = (
    <>
      <img className="pyrEmblem" src={EMBLEM_SRC} alt="" style={box(places.emblem)} data-shown={position.status === "cleared" || undefined} />
      <PocketRow state={state} act={act} places={places} t={t} />
      <Tiles state={state} act={act} places={places} me={me} t={t} />
      <SumLine hint={hintOf(state, t)} place={places.sum} />
      <TakeBack state={state} act={act} places={places} t={t} />
    </>
  );
  const figures = { par, parks: position.parks, clock, t };
  if (places.phone) {
    return (
      <TableShell viewport={viewport} at={{ ...DESKTOP, k: places.k, leave: places.leave }} label={PYRAMID_NAME} room="sp" exitLabel={labels.exit} onExit={onLeave}>
        <div className="pyrPhone" style={{ "--tile": `${places.tiles[0]!.w}px`, "--corner": places.corner, "--buttons": places.buttons } as CSSProperties}>
          <PhoneHead content={panel} places={places} t={t} onHelp={onHelp} />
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
        <div className="safeControls">
          <IconButton className="gameHelpButton pyrHelp" label={t("howToPlay")} onClick={onHelp}>
            <HelpIcon />
          </IconButton>
        </div>
      }
    >
      {middle}
      {me === null ? null : <Profile look={{ person: me, auto: false, isBot: false }} place={places.me} phone={false} active={false} chip={null} count={null} />}
      <PyramidPanel content={panel} place={places.panel} {...figures} />
    </TableShell>
  );
}

/** The side panel's heading and the way to the rules; the shell adds the way out. */
function PhoneHead({ content, places, t, onHelp }: { readonly content: PanelContent; readonly places: PhonePlaces; readonly t: PyramidTexts; readonly onHelp: () => void }) {
  const [title, about] = titleOf(content, t);
  return (
    <>
      <div className="pyrTitle" style={box(places.title)}>
        {title} <small>{about}</small>
      </div>
      <button type="button" className="mpmLeaveButton classicLeave" style={box(places.help)} aria-label={t("howToPlay")} onClick={onHelp}>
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

/** Where a tile lies now; `null` once it is gone. */
function whereIs({ free, left, slots }: PyramidPosition, at: Position, places: PyramidPlaces): Pick<PyramidTileProps, "at" | "place"> | null {
  const slot = slots.indexOf(at);
  if (slot >= 0) {
    return { at: "pocket", place: places.pockets[slot]! };
  }
  return left.includes(at) ? { at: free.includes(at) ? "free" : "covered", place: places.tiles[at]! } : null;
}

/** 0-0 and 6-6, as the table itself treats them: one touch, and they go. */
function goesAlone(state: TableState, at: Position): boolean {
  return step({ ...state, picked: null }, { kind: "touch", at }).last?.kind === "alone";
}

function Tiles({ state, act, places, me, t }: PartProps & { readonly me: Person | null }) {
  const { position, picked, partners, covered } = view(state);
  return state.deal.map((tile, at) => {
    const where = whereIs(position, at, places);
    return where === null ? null : (
      <PyramidTile
        key={at}
        tile={tile}
        {...where}
        alone={goesAlone(state, at)}
        picked={at === picked}
        lit={partners.includes(at)}
        blocks={covered?.by.includes(at) ?? false}
        look={me?.loadout}
        t={t}
        onTouch={() => act({ kind: "touch", at })}
      />
    );
  });
}

function SumLine({ hint, place }: { readonly hint: Hint | null; readonly place: Rect }) {
  return (
    <div className="pyrSum" style={box(place)} data-kind={hint?.kind} aria-live="polite">
      {hint === null || hint.line === null ? null : <b>{typeof hint.line === "string" ? hint.line : <SumText {...hint.line} />}</b>}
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
