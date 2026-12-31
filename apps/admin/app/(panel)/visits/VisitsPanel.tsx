import type { CoinFlowDays, GameCount, VisitDimension, VisitGroup, VisitSteps, VisitSummary } from "@/lib/api";
import { amount } from "@/lib/format";

import { DayBars } from "../DayBars";

/** What the panel shows: the window, the way the visits are told apart, and a country left out (`""`: none). */
export interface VisitsChoice {
  readonly days: CoinFlowDays;
  readonly by: VisitDimension;
  readonly without: string;
}

const DAY_CHOICES: readonly CoinFlowDays[] = [7, 30];

const STEPS: readonly { readonly step: keyof VisitSteps; readonly label: string }[] = [
  { step: "visits", label: "Visits" },
  { step: "opened", label: "Opened the game" },
  { step: "started", label: "Started a game" },
  { step: "finished", label: "Finished a game" }
];

const regions = new Intl.DisplayNames("en", { type: "region" });
const languages = new Intl.DisplayNames("en", { type: "language" });

/** `Unknown` is no code of a country. */
const countryName = (key: string): string => (/^[A-Z]{2}$/u.test(key) ? (regions.of(key) ?? key) : key);

const named =
  (names: Readonly<Record<string, string>>) =>
  (key: string): string =>
    names[key] ?? key;

/** Each way to tell the visits apart: its button, its column and the names of its rows. */
const DIMENSIONS: Readonly<Record<VisitDimension, { readonly button: string; readonly column: string; readonly nameOf: (key: string) => string }>> = {
  day: { button: "Day", column: "Date (UTC)", nameOf: (key) => key },
  source: {
    button: "Source",
    column: "Source",
    nameOf: named({ direct: "Direct or unknown", google: "Google", search: "Other search engines", pagat: "Pagat", site: "Other sites", friend: "A friend’s link" })
  },
  landing: {
    button: "First page",
    column: "First page",
    nameOf: named({
      game: "The game",
      home: "Overview",
      rules: "Domino Poker rules",
      howToPlay: "How to play",
      strategy: "Strategy",
      about: "About",
      teams: "Teams",
      league: "Weekly League",
      dailyPyramid: "Daily Pyramid",
      classicRules: "Classic Domino rules",
      fivesRules: "All Fives rules",
      weeklyCup: "Weekly Challenge"
    })
  },
  country: { button: "Country", column: "Country", nameOf: countryName },
  language: { button: "Language", column: "Browser language", nameOf: (key) => (key === "other" ? "Other" : (languages.of(key) ?? key)) },
  platform: { button: "Device", column: "Device", nameOf: named({ mobile: "Mobile", desktop: "Desktop", other: "Other" }) }
};
const DIMENSION_KEYS = Object.keys(DIMENSIONS) as readonly VisitDimension[];

const gameName = named({ poker: "Domino Poker", classic: "Classic Domino", fives: "All Fives", pyramid: "Daily Pyramid", online: "Online tables" });

/** A number and what part of `all` it is; the number alone when there is nothing to compare it with. */
const partOf = (value: number, all: number): string => (all === 0 ? amount(value) : `${amount(value)} (${Math.round((value / all) * 100)}%)`);

/**
 * How many visits there were, guests included, how far they came, and the games they played.
 * It holds no state and fetches nothing. `summary` is `undefined` while the answer is on its
 * way and `null` when the server gave none.
 */
export function VisitsPanel({
  summary,
  choice,
  onChoice
}: {
  readonly summary: VisitSummary | null | undefined;
  readonly choice: VisitsChoice;
  readonly onChoice: (choice: VisitsChoice) => void;
}) {
  return (
    <div className="panel">
      <div className="row">
        <h2>How far they came</h2>
        <div className="toggle">
          <CountryChoice known={summary?.by.country ?? []} without={choice.without} onWithout={(without) => onChoice({ ...choice, without })} />
          {DAY_CHOICES.map((days) => (
            <button key={days} type="button" className="secondary" aria-pressed={days === choice.days} onClick={() => onChoice({ ...choice, days })}>
              {`${days} days`}
            </button>
          ))}
        </div>
      </div>
      <VisitNumbers summary={summary} by={choice.by} onBy={(by) => onChoice({ ...choice, by })} />
      <p className="muted">
        A visit is one browser tab, from its first page until it is closed: guests and accounts alike, robots left out. Only these numbers are kept,
        nothing about a person, so one who comes back counts as a new visit.
      </p>
    </div>
  );
}

/** Your own visits count too: leaving your country out is the way to see the others. */
function CountryChoice({ known, without, onWithout }: { readonly known: readonly VisitGroup[]; readonly without: string; readonly onWithout: (country: string) => void }) {
  const countries = known.map(({ key }) => key);
  const listed = without === "" || countries.includes(without) ? countries : [...countries, without];
  return (
    <select aria-label="Leave out a country" value={without} onChange={(event) => onWithout(event.target.value)}>
      <option value="">All countries</option>
      {listed.map((country) => (
        <option key={country} value={country}>
          {`Without ${countryName(country)}`}
        </option>
      ))}
    </select>
  );
}

/** The oldest first, as bars are read. */
export const daysOf = ({ by }: VisitSummary) => by.day.map(({ key, visits }) => ({ day: key, value: visits })).reverse();

function VisitNumbers({ summary, by, onBy }: { readonly summary: VisitSummary | null | undefined; readonly by: VisitDimension; readonly onBy: (by: VisitDimension) => void }) {
  if (summary === undefined) return <p className="muted">Loading…</p>;
  if (summary === null) return <p className="muted">Unavailable.</p>;
  const { total, games } = summary;
  if (total.visits === 0 && games.length === 0) return <p className="muted">No visits.</p>;
  return (
    <>
      <div className="metrics">
        {STEPS.map(({ step, label }) => (
          <div key={step} className="metric">
            <div className="metricValue">{step === "visits" ? amount(total.visits) : partOf(total[step], total.visits)}</div>
            <div className="metricLabel">{label}</div>
          </div>
        ))}
      </div>
      <DayBars label="Visits by day" days={daysOf(summary)} />
      <div className="toggle visitsBy">
        {DIMENSION_KEYS.map((key) => (
          <button key={key} type="button" className="secondary" aria-pressed={key === by} onClick={() => onBy(key)}>
            {DIMENSIONS[key].button}
          </button>
        ))}
      </div>
      <GroupTable by={by} groups={summary.by[by]} />
      <h3>Games</h3>
      {games.length === 0 ? <p className="muted">No games.</p> : <GameTable games={games} />}
    </>
  );
}

function GroupTable({ by, groups }: { readonly by: VisitDimension; readonly groups: readonly VisitGroup[] }) {
  const { column, nameOf } = DIMENSIONS[by];
  return (
    <div className="tableWrap">
      <table>
        <thead>
          <tr>
            <th>{column}</th>
            {STEPS.map(({ step, label }) => (
              <th key={step}>{label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {groups.map((group) => (
            <tr key={group.key}>
              <td>{nameOf(group.key)}</td>
              {STEPS.map(({ step }) => (
                <td key={step}>{amount(group[step])}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function GameTable({ games }: { readonly games: readonly GameCount[] }) {
  return (
    <div className="tableWrap">
      <table>
        <thead>
          <tr>
            <th>Game</th>
            <th>Started</th>
            <th>Finished</th>
          </tr>
        </thead>
        <tbody>
          {games.map(({ key, started, finished }) => (
            <tr key={key}>
              <td>{gameName(key)}</td>
              <td>{amount(started)}</td>
              <td>{partOf(finished, started)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
