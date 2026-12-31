import type { CoinFlow, CoinFlowDays } from "@/lib/api";
import { amount } from "@/lib/format";

const DAY_CHOICES: readonly CoinFlowDays[] = [7, 30];

/** The lines of the teams and the league. Any other reason is shown as it is written in the ledger. */
const REASON_TEXT: Readonly<Record<string, string>> = {
  team_create: "Teams: price of founding",
  team_deposit: "Teams: put into a bank",
  crystal_invest: "Teams: invested in a crystal",
  crystal_back: "Teams: a tenth back from a crystal",
  team_grant: "Teams: given from a bank",
  team_share: "Teams: share of a bank",
  team_burned: "Teams: burned with a bank",
  team_income: "Teams: paid by a crystal",
  league_reward: "League: prize of a week",
  puzzle_reward: "Puzzles: all three of a day answered"
};

/**
 * Coins in and out per ledger reason, with a total. It holds no state and
 * fetches nothing. `rows` is `undefined` while the answer is on its way and
 * `null` when the server gave none.
 */
export function CoinsPanel({
  days,
  rows,
  onDays
}: {
  readonly days: CoinFlowDays;
  readonly rows: readonly CoinFlow[] | null | undefined;
  readonly onDays: (days: CoinFlowDays) => void;
}) {
  return (
    <div className="panel">
      <div className="row">
        <h2>Coins by reason</h2>
        <div className="toggle">
          {DAY_CHOICES.map((choice) => (
            <button
              key={choice}
              type="button"
              className="secondary"
              aria-pressed={choice === days}
              onClick={() => onDays(choice)}
            >
              {`${choice} days`}
            </button>
          ))}
        </div>
      </div>
      <CoinsTable rows={rows} />
    </div>
  );
}

function CoinsTable({ rows }: { readonly rows: readonly CoinFlow[] | null | undefined }) {
  if (rows === undefined) {
    return <p className="muted">Loading…</p>;
  }
  if (rows === null) {
    return <p className="muted">Unavailable.</p>;
  }
  if (rows.length === 0) {
    return <p className="muted">No coin movements.</p>;
  }
  const inflow = rows.reduce((sum, row) => sum + row.inflow, 0);
  const outflow = rows.reduce((sum, row) => sum + row.outflow, 0);
  return (
    <div className="tableWrap">
      <table>
        <thead>
          <tr>
            <th>Reason</th>
            <th>In</th>
            <th>Out</th>
            <th>Players</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.reason}>
              <td>{REASON_TEXT[row.reason] ?? row.reason}</td>
              <td>{amount(row.inflow)}</td>
              <td>{amount(row.outflow)}</td>
              <td>{amount(row.players)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th>Total</th>
            <th>{amount(inflow)}</th>
            <th>{amount(outflow)}</th>
            <th>{`Difference ${amount(inflow - outflow)}`}</th>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
