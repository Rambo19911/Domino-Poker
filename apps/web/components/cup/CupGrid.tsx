"use client";

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";

import type { CupFormat } from "../../lib/cup/format";
import { keyOf, peopleAt, playersNamed, wayOf, type CupGridView, type GridStage, type GridTable, type GridThread } from "../../lib/cup/grid";
import { gridLayout, threadWays, type Box, type GridLayout } from "../../lib/cup/gridLayout";
import { stageName, stageProgress } from "../../lib/cup/stageText";
import { sitterName, tableNumber, type SeatView } from "../../lib/cup/tablesView";
import type { CupTexts } from "../../lib/cup/texts";
import { effectsAllowed } from "../../lib/effects/motion";
import { Mycelium, type MyceliumThread } from "../../lib/effects/mycelium";

import { BotMark } from "./BotMark";
import { CupPlayerAvatar } from "./CupPlayerAvatar";
import { tableState } from "./CupTableCard";

/** Narrower than this the grid is a list of stages, without threads: a phone has no room for them. */
const NARROW = 640;
/** How long a card glows once nutrients have reached it. */
const FED_MS = 900;

interface GridProps {
  readonly view: CupGridView;
  readonly viewerId: string | null;
  /** Said over the grid: nobody is drawn yet, or the connection is lost. */
  readonly note: string | null;
  /** What a pressed card tells. */
  readonly details: (table: GridTable) => ReactNode;
  /** Opens a stage's list; left out while there is nothing to list. */
  readonly onStage?: (index: number) => void;
  readonly t: CupTexts;
  readonly f: CupFormat;
}

/**
 * The whole cup at a glance: a card for every table, four faces on each once
 * it is drawn, and threads of mycelium between the tables players went
 * through. The cards are as large as their number allows.
 */
export function CupGrid({ view, viewerId, note, details, onStage, t, f }: GridProps) {
  const [query, setQuery] = useState("");
  const [hovered, setHovered] = useState<GridTable | null>(null);
  const [pressed, setPressed] = useState<string | null>(null);
  const field = useRef<HTMLDivElement>(null);
  const size = useSize(field);
  const counts = view.stages.map((row) => row.tables.length).join();
  const layout = useMemo(
    () => (size === null || size.width < NARROW ? null : gridLayout(counts.split(",").map(Number), size.width, size.height)),
    [counts, size]
  );
  const drawn = view.stages.some((row) => row.tables.some((table) => table.seats !== null));
  const found = useMemo(() => foundIn(view, query), [view, query]);
  const lit = useMemo(() => (found.size > 0 || hovered === null ? found : wayOf(view, new Set(peopleAt(hovered)))), [view, found, hovered]);
  const own = useMemo(() => wayOf(view, new Set(viewerId === null ? [] : [viewerId])), [view, viewerId]);
  const close = useCallback(() => setPressed(null), []);
  const opened = pressed === null ? undefined : view.stages.flatMap((row) => row.tables).find((table) => keyOf(table) === pressed);

  const card = (table: GridTable, box: Box | undefined) => (
    <GridCard
      key={keyOf(table)}
      table={table}
      box={box}
      rounds={view.stages[table.stage]!.stage.rounds}
      final={view.stages[table.stage]!.stage.rule === "final"}
      dim={query.trim() !== "" && !found.has(keyOf(table))}
      lit={found.has(keyOf(table))}
      open={pressed === keyOf(table)}
      onPress={setPressed}
      onHover={setHovered}
      t={t}
    />
  );

  return (
    <div className="cupGrid" data-narrow={(size !== null && layout === null) || undefined}>
      {note === null && !drawn ? null : (
        <div className="cupTools cupGridTools">
          {drawn ? (
            <input
              className="cupSearch"
              type="search"
              value={query}
              placeholder={t("tbSearch")}
              aria-label={t("tbSearch")}
              onChange={(event) => setQuery(event.target.value)}
            />
          ) : null}
          {note === null ? null : (
            <p className="cupGridNote" role="status">
              {note}
            </p>
          )}
          {query.trim() !== "" && found.size === 0 ? <p className="cupGridNote">{t("tbNoMatch")}</p> : null}
        </div>
      )}
      {layout === null ? null : (
        <div className="cupGridHeads" role="group" aria-label={t("tbStages")}>
          {view.stages.map((row, index) => (
            <Heading key={index} row={row} place={headingPlace(layout, index)} onStage={onStage} t={t} f={f} />
          ))}
          <div className="cupGridHead" data-final="" style={headingPlace(layout, view.stages.length)}>
            <span className="cupRailName">{t("ovChampion")}</span>
            <span className="cupRailSub">{sitterName(view.champion, "–")}</span>
          </div>
        </div>
      )}
      <div className="cupGridField" ref={field}>
        {size === null ? null : layout === null ? (
          <>
            {view.stages.map((row, index) => (
              <section key={index} className="cupGridStage">
                <Heading row={row} onStage={onStage} t={t} f={f} />
                <div className="cupGridWrap">{row.tables.map((table) => card(table, undefined))}</div>
              </section>
            ))}
            {view.champion === null ? null : (
              <section className="cupGridStage">
                <div className="cupGridHead" data-final="">
                  <span className="cupRailName">{t("ovChampion")}</span>
                  <span className="cupRailSub">{sitterName(view.champion, "")}</span>
                </div>
                <Champion view={view} />
              </section>
            )}
          </>
        ) : (
          <div className="cupGridRoom" style={{ height: layout.height }}>
            <Threads view={view} layout={layout} own={own} lit={lit} dimmed={query.trim() !== ""} room={field} />
            {view.stages.map((row, index) => row.tables.map((table, at) => card(table, layout.blocks[index]?.cards[at])))}
            <Champion view={view} box={layout.champion} />
          </div>
        )}
        {opened === undefined ? null : (
          <Details key={pressed} of={opened} room={field} onClose={close} t={t}>
            {details(opened)}
          </Details>
        )}
      </div>
    </div>
  );
}

/** The cards and threads a search finds: a table by its number, or a player's whole way. */
function foundIn(view: CupGridView, query: string): ReadonlySet<string> {
  const number = tableNumber(query);
  if (number === null) return wayOf(view, playersNamed(view, query));
  return new Set(view.stages.flatMap((row) => row.tables.filter((table) => table.seats !== null && table.no === number).map(keyOf)));
}

/** The room of an element, as it changes; null until it is measured. */
function useSize(ref: RefObject<HTMLElement | null>): { readonly width: number; readonly height: number } | null {
  const [size, setSize] = useState<{ readonly width: number; readonly height: number } | null>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (element === null) return;
    const measure = (): void => {
      const width = element.clientWidth;
      const height = element.clientHeight;
      setSize((known) => (known?.width === width && known.height === height ? known : { width, height }));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}

/** A heading stands over the middle of its stage and may use most of the room beside it. */
function headingPlace(layout: GridLayout, index: number): CSSProperties {
  const slots = [...layout.blocks.map((block) => ({ middle: block.slot.x + block.slot.w / 2, w: block.slot.w })), { middle: layout.champion.x + layout.champion.w / 2, w: layout.champion.w }];
  const here = slots[index]!;
  const room = slots.filter((_, at) => Math.abs(at - index) === 1).map((other) => Math.abs(other.middle - here.middle) - other.w / 2 - 8);
  const half = Math.min(...room, here.middle, layout.width - here.middle, 120);
  const w = Math.max(here.w, 2 * half);
  return { left: here.middle - w / 2, width: w };
}

function Heading({ row, place, onStage, t, f }: { readonly row: GridStage; readonly place?: CSSProperties; readonly onStage: ((index: number) => void) | undefined; readonly t: CupTexts; readonly f: CupFormat }) {
  const { stage } = row;
  const body = (
    <>
      <span className="cupRailName">
        {stageName(stage, t)}
        {onStage === undefined ? null : <span aria-hidden="true"> ›</span>}
      </span>
      <span className="cupRailSub">{stageProgress(stage, t, f)}</span>
    </>
  );
  const data = { className: "cupGridHead", "data-state": "state" in stage ? stage.state : "pending", "data-final": stage.rule === "final" || undefined, style: place };
  return onStage === undefined ? (
    <div {...data}>{body}</div>
  ) : (
    <button type="button" {...data} onClick={() => onStage(stage.index)}>
      {body}
    </button>
  );
}

const boxStyle = (box: Box | undefined): CSSProperties | undefined =>
  box === undefined ? undefined : ({ left: box.x, top: box.y, "--side": `${box.w}px` } as CSSProperties);

const EMPTY_SEATS = [0, 1, 2, 3] as const;

/** One table: its number in the middle, and round it four faces, or four empty seats until it is drawn. */
const GridCard = memo(function GridCard({
  table,
  box,
  rounds,
  final,
  dim,
  lit,
  open,
  onPress,
  onHover,
  t
}: {
  readonly table: GridTable;
  readonly box: Box | undefined;
  readonly rounds: number;
  readonly final: boolean;
  readonly dim: boolean;
  readonly lit: boolean;
  readonly open: boolean;
  readonly onPress: (key: string) => void;
  readonly onHover: (table: GridTable | null) => void;
  readonly t: CupTexts;
}) {
  const number = (
    <b className="cupGridNo" aria-hidden="true">
      {table.no}
    </b>
  );
  if (table.seats === null || table.table === null) {
    return (
      <div className="cupGridCard" data-key={keyOf(table)} data-state="empty" data-dim={dim || undefined} style={boxStyle(box)} aria-hidden="true">
        {EMPTY_SEATS.map((seat) => (
          <i key={seat} className="cupGridSeat" />
        ))}
        {number}
      </div>
    );
  }
  const words = [t("tbTable", { table: table.no }), table.mine ? t("tbYourTable") : "", tableState(table.table, rounds, t), table.seats.map((seat) => sitterName(seat.player, t("botLabel"))).join(", ")];
  return (
    <button
      type="button"
      className="cupGridCard"
      data-key={keyOf(table)}
      data-state={table.table.st}
      data-mine={table.mine || undefined}
      data-dim={dim || undefined}
      data-lit={lit || undefined}
      style={boxStyle(box)}
      aria-label={words.filter((word) => word !== "").join(". ")}
      aria-expanded={open}
      onClick={() => onPress(keyOf(table))}
      onPointerEnter={() => onHover(table)}
      onPointerLeave={() => onHover(null)}
      onFocus={() => onHover(table)}
      onBlur={() => onHover(null)}
    >
      {table.seats.map((seat, index) => (
        <span key={index} className="cupGridSeat" data-fate={fateOf(seat, final)}>
          {seat.player === null ? <BotMark /> : seat.player === "gone" ? <span className="cupGridGone">{sitterName(seat.player, "")}</span> : <CupPlayerAvatar player={seat.player} size={48} isPicture />}
        </span>
      ))}
      {number}
    </button>
  );
});

/** In the final only the champion's face is marked. */
const fateOf = (seat: SeatView, final: boolean): string | undefined => seat.fate ?? (final && seat.place === 1 ? "champion" : undefined);

function Champion({ view, box }: { readonly view: CupGridView; readonly box?: Box }) {
  return (
    <div className="cupGridChampion" data-key="champion" data-known={view.champion !== null || undefined} style={boxStyle(box)}>
      {view.champion === null || view.champion === "gone" ? (
        <img src="/assets/images/cup-trophy.webp" alt="" draggable={false} />
      ) : (
        <CupPlayerAvatar player={view.champion} size={96} />
      )}
    </div>
  );
}

function Threads({
  view,
  layout,
  own,
  lit,
  dimmed,
  room
}: {
  readonly view: CupGridView;
  readonly layout: GridLayout;
  readonly own: ReadonlySet<string>;
  readonly lit: ReadonlySet<string>;
  /** A search is on: what it does not find steps back. */
  readonly dimmed: boolean;
  readonly room: RefObject<HTMLElement | null>;
}) {
  const under = useRef<HTMLCanvasElement>(null);
  const over = useRef<HTMLCanvasElement>(null);
  const mycelium = useRef<Mycelium | null>(null);
  const ways = useMemo(() => threadWays(view, layout), [view, layout]);
  const cards = useMemo(() => [...layout.blocks.flatMap((block) => block.cards), layout.champion], [layout]);

  useEffect(() => {
    if (under.current === null || over.current === null) return;
    mycelium.current = Mycelium.on(under.current, over.current, effectsAllowed(), (key) => glow(room.current, key));
    return () => mycelium.current?.stop();
  }, [room]);

  useEffect(() => {
    const style = under.current === null ? null : getComputedStyle(under.current);
    const ink = (name: string, otherwise: string): string => style?.getPropertyValue(name).trim() || otherwise;
    mycelium.current?.look(layout.width, layout.height, Math.min(2, window.devicePixelRatio || 1), {
      line: ink("--text-primary-rgb", "255 255 255"),
      glow: ink("--cup-gold-rgb", "214 173 71"),
      own: ink("--primary-rgb", "94 255 216")
    });
  }, [layout]);

  useEffect(() => {
    mycelium.current?.show(
      view.threads.map((thread) => threadOf(thread, ways.get(thread.id) ?? [], { own, lit, dimmed })),
      cards
    );
  }, [view, ways, cards, own, lit, dimmed]);

  return (
    <>
      <canvas ref={under} className="cupGridThreads" aria-hidden="true" />
      <canvas ref={over} className="cupGridThreads" aria-hidden="true" />
    </>
  );
}

/** How much of a thread has grown: all of a way taken, and to the edge of its stage where a table waits for the draw. */
const ALIVE = { plan: 0, ready: 0.4, taken: 1 } as const;

function threadOf(
  thread: GridThread,
  points: MyceliumThread["points"],
  { own, lit, dimmed }: { readonly own: ReadonlySet<string>; readonly lit: ReadonlySet<string>; readonly dimmed: boolean }
): MyceliumThread {
  const tone = lit.has(thread.id) ? "lit" : dimmed ? "dim" : own.has(thread.id) ? "own" : "plain";
  return { id: thread.id, points, to: keyOf(thread.to), alive: ALIVE[thread.kind], order: thread.from.stage, tone };
}

/** Nutrients have reached a card: it glows for a moment. Not worth drawing the grid again for. */
function glow(room: HTMLElement | null, key: string): void {
  const card = room?.querySelector<HTMLElement>(`[data-key="${key}"]`);
  if (card == null) return;
  card.dataset.fed = "";
  window.setTimeout(() => delete card.dataset.fed, FED_MS);
}

/** A pressed card's table in full, beside the card. Escape and a press anywhere else put it away. */
/** A dialog over the cup, such as the card of a player in the panel: what is pressed there is not outside the panel. */
const MODAL = '[aria-modal="true"]';

function Details({ of: table, room, onClose, children, t }: { readonly of: GridTable; readonly room: RefObject<HTMLElement | null>; readonly onClose: () => void; readonly children: ReactNode; readonly t: CupTexts }) {
  const panel = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ readonly left: number; readonly top: number } | null>(null);
  const key = keyOf(table);

  useLayoutEffect(() => {
    const card = room.current?.querySelector<HTMLElement>(`[data-key="${key}"]`);
    if (card == null || room.current === null || panel.current === null) return;
    setAt(beside(room.current, card, panel.current));
  }, [key, room]);

  useEffect(() => {
    const field = room.current;
    const shown = panel.current;
    shown?.focus({ preventScroll: true });
    const onDown = (event: PointerEvent): void => {
      const target = event.target as Element;
      if (target.closest(MODAL) !== null) return;
      if (shown?.contains(target) !== true && target.closest(".cupGridCard") === null) onClose();
    };
    // Before the layer's own Escape, which would close the whole cup.
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== "Escape" || document.querySelector(MODAL) !== null) return;
      event.preventDefault();
      onClose();
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey, true);
      // The focus was in the panel, which is gone: back to the card it came from.
      if (document.activeElement === document.body || shown?.contains(document.activeElement) === true) {
        field?.querySelector<HTMLElement>(`[data-key="${key}"]`)?.focus({ preventScroll: true });
      }
    };
  }, [key, room, onClose]);

  return (
    <div
      ref={panel}
      className="cupGridDetails glass"
      data-frame="off"
      role="dialog"
      aria-label={t("tbTable", { table: table.no })}
      tabIndex={-1}
      style={at ?? { left: 0, top: 0 }}
    >
      {children}
    </div>
  );
}

const APART = 10;

/** To the right of the card, or to the left where there is no room; under it on a phone. Always inside the field. */
function beside(room: HTMLElement, card: HTMLElement, panel: HTMLElement): { readonly left: number; readonly top: number } {
  const field = room.getBoundingClientRect();
  const at = card.getBoundingClientRect();
  const x = at.left - field.left + room.scrollLeft;
  const y = at.top - field.top + room.scrollTop;
  const { offsetWidth: w, offsetHeight: h } = panel;
  const right = x + at.width + APART;
  const left = x - w - APART;
  const highest = room.scrollTop + 4;
  const inside = (value: number, most: number): number => Math.max(4, Math.min(value, most));
  const lowest = Math.max(highest, room.scrollTop + room.clientHeight - h - 4);
  if (right + w <= room.clientWidth) return { left: right, top: Math.max(highest, Math.min(y, lowest)) };
  if (left >= 0) return { left, top: Math.max(highest, Math.min(y, lowest)) };
  return { left: inside(x + at.width / 2 - w / 2, room.clientWidth - w - 4), top: y + at.height + APART };
}
