"use client";

import { LEVELS, makeDeal, type Level } from "@domino-poker/core/pyramid";
import { avatarFilePath, parsePublicKey, type PyramidRow } from "@domino-poker/shared";
import { notFound } from "next/navigation";
import { use, useEffect, useState } from "react";

import type { GameClock, PanelContent } from "../../../components/pyramid/PyramidPanel";
import { PyramidTable } from "../../../components/pyramid/PyramidTable";
import { getAppStrings, isLocale } from "../../../lib/i18n";
import { tableFrom } from "../../../lib/pyramid/saved";
import { step, view, type Action, type TableState } from "../../../lib/pyramid/table";
import { pyramidTexts } from "../../../lib/pyramid/texts";
import { isThemeId } from "../../../lib/theme";
import { useAudioSettings } from "../../../lib/useAudioSettings";

// Practice at the Daily Pyramid's table, and any moment of it: `?seed=day-a`, `?pockets=1` (to 3), `?moves=t21,m22+24,p23`.
// `?list=1` has the best of a day in the panel in place of the levels, `?material=mat.walnut` tiles of a bought material,
// `?guest=1` nobody in the seat, `?theme=rain` a theme and `?lang=lv` a language.

type Asked = Partial<Record<"seed" | "pockets" | "moves" | "list" | "material" | "guest" | "theme" | "lang", string>>;

const noop = (): void => undefined;

const BEST: readonly (readonly [name: string, parks: number, seconds: number])[] = [
  ["Ozols", 4, 131], ["Kestrel", 4, 178], ["Lina", 4, 246], ["Marcin", 5, 122], ["Sofia R", 5, 203],
  ["Tuisku", 5, 307], ["Bram", 6, 158], ["Marta", 6, 290], ["Viktor", 7, 199], ["Nadia", 8, 64_931]
];
const ROWS = BEST.map(([username, parks, seconds], nth): PyramidRow => ({
  place: nth + 1,
  publicKey: parsePublicKey(String(nth).repeat(32))!,
  username,
  avatar: `avatar-${String(nth + 4).padStart(2, "0")}`,
  parks,
  timeMs: seconds * 1000
}));
const DAY: PanelContent = { kind: "day", about: "24 December", rows: ROWS, own: ROWS[7]!.publicKey };

interface Game {
  readonly level: Level;
  readonly par: number;
  readonly table: TableState;
  readonly clock: GameClock;
}

function newGame(level: Level, seed: string = crypto.randomUUID(), moves: readonly string[] = []): Game {
  const { deal, par } = makeDeal(seed, LEVELS[level]);
  return { level, par, table: tableFrom(deal, LEVELS[level], { day: "", moves, undos: 0 }), clock: { since: Date.now() } };
}

function afterStep(game: Game, action: Action): Game {
  const table = step(game.table, action);
  const isCleared = view(table).position.status === "cleared";
  return { ...game, table, clock: isCleared && "since" in game.clock ? { ms: Date.now() - game.clock.since } : game.clock };
}

function firstGame({ seed, pockets, moves = "" }: Asked): Game {
  const level = (Object.keys(LEVELS) as Level[]).find((one) => String(LEVELS[one]) === pockets) ?? "normal";
  // An address has a space where a plus was written.
  return newGame(level, seed, moves.split(",").filter(Boolean).map((move) => move.replace(" ", "+")));
}

function Practice({ asked }: { readonly asked: Asked }) {
  const [game, setGame] = useState<Game | null>(null);
  const audio = useAudioSettings();
  // A deal without a seed is another one each time, and the table is laid out by the window: both wait for the browser.
  useEffect(() => setGame(firstGame(asked)), [asked]);
  if (game === null) return null;
  const { theme, lang = "en", list, guest, material } = asked;
  const locale = isLocale(lang) ? lang : "en";
  return (
    <div data-theme={isThemeId(theme) ? theme : undefined}>
      <PyramidTable
        state={game.table}
        act={(action) => setGame((now) => now && afterStep(now, action))}
        par={game.par}
        clock={game.clock}
        panel={list === undefined ? { kind: "practice", level: game.level, onNew: (level) => setGame(newGame(level)) } : DAY}
        me={guest === undefined ? { name: "Marta", avatarUrl: avatarFilePath("avatar-01"), title: "Mushroom", loadout: { material } } : null}
        t={pyramidTexts(locale)}
        labels={getAppStrings(locale)}
        audio={audio}
        onHelp={noop}
        onLeave={noop}
      />
    </div>
  );
}

export default function PyramidPage({ searchParams }: { readonly searchParams: Promise<Asked> }) {
  // Before the address is read: the build then makes one plain 404 of it.
  if (process.env.NODE_ENV === "production") notFound();
  return <Practice asked={use(searchParams)} />;
}
