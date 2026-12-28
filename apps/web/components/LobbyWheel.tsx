"use client";

import { GlassSlider } from "./GlassControls";
import { Fragment, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import type { AppStrings } from "../lib/i18n";
import { LOGO_SRC } from "../lib/site";

/** Where a branch is drawn: on the desktop wheel, or beside the compact panel's logo. */
export type BranchPlace = "wheel" | "compact";

/**
 * A feature that grows out of the lobby's centre (the Weekly Cup). Both layouts
 * draw every branch, each in its own way: one list, read by the wheel and the
 * compact panel alike.
 */
export interface LobbyBranch {
  readonly id: string;
  /** Where the compact panel has it: beside its logo, where there is room for two, or as a plate in the row under the buttons. */
  readonly compact: "beside" | "plate";
  readonly render: (place: BranchPlace) => ReactNode;
}

/** The one number the wheel's arc and the compact slider choose: the rounds of a game, or the points of another. */
export interface WheelDial {
  readonly label: string;
  readonly decreaseLabel: string;
  readonly increaseLabel: string;
  readonly min: number;
  readonly max: number;
  /** The values the dial stops at are `min`, `min + step`, … */
  readonly step: number;
  readonly value: number;
  readonly onChange: (value: number) => void;
}

/** What both layouts of the lobby's centre are drawn from. */
interface HubProps {
  readonly disabled: boolean;
  readonly labels: AppStrings;
  readonly dial: WheelDial;
  readonly onStartSinglePlayer: () => void;
  readonly onStartMultiplayer: () => void;
  readonly branches: readonly LobbyBranch[];
  /** What stands in the centre in place of the bare logo (the coin of two games). Without it the centre is as it always was. */
  readonly coin?: ReactNode;
}

function drawBranches(branches: readonly LobbyBranch[], place: BranchPlace): ReactNode {
  return branches.map((branch) => <Fragment key={branch.id}>{branch.render(place)}</Fragment>);
}

export function LobbyWheel({ disabled, labels, dial, onStartSinglePlayer, onStartMultiplayer, branches, coin }: HubProps) {
  const playButtonPoint = getWheelPoint(348, 215);
  const multiplayerButtonPoint = getWheelPoint(12, 215);

  return (
    <div className="modeWheel" aria-label={labels.gameModes}>
      <svg className="modeWheelArt" viewBox="0 0 500 500" aria-hidden="true">
        <defs>
          <path
            id="single-player-label-path"
            d="M 118 162 A 170 170 0 0 1 382 162"
          />
          <path
            id="multiplayer-label-path"
            d="M 115 360 A 170 170 0 0 0 385 360"
          />
        </defs>
        <path
          className="modeWheelArc top"
          d="M 6 235 A 245 245 0 0 1 494 235 L 394 235 A 145 145 0 0 0 106 235 Z"
        />
        <path
          className="modeWheelArc bottom"
          d="M 494 265 A 245 245 0 0 1 6 265 L 106 265 A 145 145 0 0 0 394 265 Z"
        />
        <text className="modeWheelText top">
          <textPath href="#single-player-label-path" startOffset="50%">
            {labels.modeSinglePlayer}
          </textPath>
        </text>
        <text className="modeWheelText bottom">
          <textPath href="#multiplayer-label-path" startOffset="50%">
            {labels.modeMultiplayer}
          </textPath>
        </text>
      </svg>

      <div className="singleModeControls">
        <RoundArcSelector dial={dial} disabled={disabled} id="single-player-round-count" />

        <button
          className="playButton"
          style={{
            left: formatWheelPercent(playButtonPoint.x),
            top: formatWheelPercent(playButtonPoint.y)
          } as CSSProperties}
          type="button"
          disabled={disabled}
          onClick={onStartSinglePlayer}
        >
          {labels.play}
        </button>
      </div>

      <div className="multiModeControls">
        <button
          className="playButton multiplayerButton"
          style={{
            left: formatWheelPercent(multiplayerButtonPoint.x),
            top: formatWheelPercent(multiplayerButtonPoint.y)
          } as CSSProperties}
          type="button"
          disabled={disabled}
          aria-label={labels.modeMultiplayer}
          onClick={onStartMultiplayer}
        >
          {labels.mpEnter}
        </button>
      </div>

      {coin ? <div className="modeWheelLogo modeWheelCoin">{coin}</div> : <div className="modeWheelLogo"><img src={LOGO_SRC} alt="" /></div>}
      {drawBranches(branches, "wheel")}
    </div>
  );
}

/**
 * The compact lobby. Without a branch the panel is as it always was: the bare logo. `firstPlate` and `lastPlate`: the ends
 * of the row of plates, which grow out of nothing, for on the wheel's side they stand elsewhere.
 */
export function CompactLobbyPanel({ disabled, labels, dial, onStartSinglePlayer, onStartMultiplayer, branches, coin, firstPlate, lastPlate }: HubProps & { readonly firstPlate?: ReactNode; readonly lastPlate?: ReactNode }) {
  const beside = branches.filter((branch) => branch.compact === "beside");
  const plates = branches.filter((branch) => branch.compact === "plate");
  const logo = coin ? <div className="compactLobbyLogo compactLobbyCoin">{coin}</div> : <img className="compactLobbyLogo" src={LOGO_SRC} alt="" />;
  return (
    <div className="compactLobbyPanel" aria-label={labels.gameModes}>
      {beside.length === 0 ? (
        logo
      ) : (
        <div className="cupCompactHub">
          {logo}
          {drawBranches(beside, "compact")}
        </div>
      )}
      <CompactRoundSelector dial={dial} disabled={disabled} id="compact-single-player-round-count" />
      <button
        className="compactPlayButton"
        type="button"
        disabled={disabled}
        onClick={onStartSinglePlayer}
      >
        {labels.modeSinglePlayer}
      </button>
      <button
        className="compactMultiplayerButton"
        type="button"
        disabled={disabled}
        onClick={onStartMultiplayer}
      >
        {labels.modeMultiplayer}
      </button>
      {plates.length > 0 || firstPlate || lastPlate ? (
        <div className="lobbyPlates">
          {firstPlate}
          {drawBranches(plates, "compact")}
          {lastPlate}
        </div>
      ) : null}
    </div>
  );
}

function CompactRoundSelector({ dial, disabled, id }: { readonly dial: WheelDial; readonly disabled: boolean; readonly id: string }) {
  const { decreaseLabel, increaseLabel, label, max, min, step, value } = dial;
  const setClampedValue = (nextValue: number) => {
    dial.onChange(snapToDial(nextValue, dial));
  };

  return (
    <div className="compactRoundSelector">
      <div className="compactRoundHeader">
        <label htmlFor={id}>{label}</label>
        <output htmlFor={id}>{value}</output>
      </div>
      <div className="compactRoundControls">
        <button
          className="compactRoundStep"
          type="button"
          disabled={disabled || value <= min}
          aria-label={decreaseLabel}
          onClick={() => setClampedValue(value - step)}
        >
          -
        </button>
        <GlassSlider
          id={id}
          min={min}
          max={max}
          step={step}
          value={value}
          disabled={disabled}
          aria-label={label}
          onChange={(event) => setClampedValue(event.currentTarget.valueAsNumber)}
        />
        <button
          className="compactRoundStep"
          type="button"
          disabled={disabled || value >= max}
          aria-label={increaseLabel}
          onClick={() => setClampedValue(value + step)}
        >
          +
        </button>
      </div>
    </div>
  );
}

const wheelCenter = 250;
const roundArcRadius = 214;
const roundArcStartAngle = 214;
const roundArcEndAngle = 326;
const roundArcPath = describeArc(
  wheelCenter,
  wheelCenter,
  roundArcRadius,
  roundArcStartAngle,
  roundArcEndAngle
);

function RoundArcSelector({ dial, disabled, id }: { readonly dial: WheelDial; readonly disabled: boolean; readonly id: string }) {
  const { decreaseLabel, increaseLabel, label, max, min, step, value } = dial;
  const [isDragging, setIsDragging] = useState(false);
  const progress = (value - min) / (max - min);
  const thumb = getRoundArcPoint(progress);
  const minusPoint = getWheelPoint(206, 210);
  const plusPoint = getWheelPoint(334, 210);
  const labelPoint = getWheelPoint(220, 185);
  const valuePoint = getWheelPoint(270, 188);

  const setClampedValue = (nextValue: number) => {
    dial.onChange(snapToDial(nextValue, dial));
  };

  const setValueFromPointer = (event: PointerEvent<SVGSVGElement>) => {
    if (!disabled) setClampedValue(min + arcProgressAt(event) * (max - min));
  };

  return (
    <div className="roundArcSelector">
      <span
        className="roundArcLabel"
        style={{
          left: formatWheelPercent(labelPoint.x),
          top: formatWheelPercent(labelPoint.y)
        } as CSSProperties}
      >
        {label}
      </span>
      <output
        className="roundArcValue"
        htmlFor={id}
        style={{
          left: formatWheelPercent(valuePoint.x),
          top: formatWheelPercent(valuePoint.y)
        } as CSSProperties}
      >
        {value}
      </output>
      <button
        className="roundArcStep minus"
        style={{
          left: formatWheelPercent(minusPoint.x),
          top: formatWheelPercent(minusPoint.y)
        } as CSSProperties}
        type="button"
        disabled={disabled || value <= min}
        aria-label={decreaseLabel}
        onClick={() => setClampedValue(value - step)}
      >
        -
      </button>
      <svg
        id={id}
        className="roundArcSvg"
        viewBox="0 0 500 500"
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        onPointerDown={(event) => {
          setIsDragging(true);
          event.currentTarget.setPointerCapture(event.pointerId);
          setValueFromPointer(event);
        }}
        onPointerMove={(event) => {
          if (isDragging) setValueFromPointer(event);
        }}
        onPointerUp={() => setIsDragging(false)}
        onPointerCancel={() => setIsDragging(false)}
        onKeyDown={(event) => {
          const turn = KEY_TURNS[event.key];
          if (disabled || turn === undefined) return;
          event.preventDefault();
          setClampedValue(value + turn * step);
        }}
      >
        <path className="roundArcTrack" d={roundArcPath} pathLength={100} />
        {progress > 0 ? (
          <path
            className="roundArcActive"
            d={roundArcPath}
            pathLength={100}
            strokeDasharray={`${formatNumber(progress * 100)} 100`}
          />
        ) : null}
        <circle
          className="roundArcThumbHalo"
          cx={formatNumber(thumb.x)}
          cy={formatNumber(thumb.y)}
          r="16"
        />
        <circle
          className="roundArcThumb"
          cx={formatNumber(thumb.x)}
          cy={formatNumber(thumb.y)}
          r="10"
        />
      </svg>
      <button
        className="roundArcStep plus"
        style={{
          left: formatWheelPercent(plusPoint.x),
          top: formatWheelPercent(plusPoint.y)
        } as CSSProperties}
        type="button"
        disabled={disabled || value >= max}
        aria-label={increaseLabel}
        onClick={() => setClampedValue(value + step)}
      >
        +
      </button>
    </div>
  );
}

/** The arrow keys that turn the dial, and which way: a step down or a step up. */
const KEY_TURNS: Readonly<Record<string, -1 | 1>> = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 };

/** How far along the arc a pointer is, from its start (0) to its end (1); beyond either end it is that end. */
function arcProgressAt(event: PointerEvent<SVGSVGElement>): number {
  const rect = event.currentTarget.getBoundingClientRect();
  const localX = ((event.clientX - rect.left) / rect.width) * 500;
  const localY = ((event.clientY - rect.top) / rect.height) * 500;
  const angle = normalizeDegrees((Math.atan2(localY - wheelCenter, localX - wheelCenter) * 180) / Math.PI);
  const clampedAngle = Math.min(roundArcEndAngle, Math.max(roundArcStartAngle, angle));
  return (clampedAngle - roundArcStartAngle) / (roundArcEndAngle - roundArcStartAngle);
}

/** The value of the dial nearest to a number: one of its steps, inside its range. */
function snapToDial(value: number, { min, max, step }: WheelDial): number {
  if (!Number.isFinite(value)) return min;
  const stepped = min + Math.round((value - min) / step) * step;
  return Math.min(max, Math.max(min, stepped));
}

function getRoundArcPoint(progress: number): { x: number; y: number } {
  return getWheelPoint(
    roundArcStartAngle + progress * (roundArcEndAngle - roundArcStartAngle),
    roundArcRadius
  );
}

function getWheelPoint(angleDegrees: number, radius: number): { x: number; y: number } {
  const radians = (angleDegrees * Math.PI) / 180;
  return {
    x: wheelCenter + radius * Math.cos(radians),
    y: wheelCenter + radius * Math.sin(radians)
  };
}

function describeArc(
  centerX: number,
  centerY: number,
  radius: number,
  startAngle: number,
  endAngle: number
): string {
  const start = getWheelPoint(startAngle, radius);
  const end = getWheelPoint(endAngle, radius);
  const largeArcFlag = endAngle - startAngle <= 180 ? 0 : 1;
  return `M ${start.x.toFixed(3)} ${start.y.toFixed(3)} A ${radius} ${radius} 0 ${largeArcFlag} 1 ${end.x.toFixed(3)} ${end.y.toFixed(3)}`;
}

function formatWheelPercent(value: number): string {
  return `${formatNumber(value / 5)}%`;
}

function formatNumber(value: number): string {
  return value.toFixed(4);
}

function normalizeDegrees(degrees: number): number {
  return (degrees + 360) % 360;
}
