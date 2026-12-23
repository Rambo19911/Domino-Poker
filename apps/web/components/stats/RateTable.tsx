export interface RateRow {
  readonly name: string;
  /** What the percentage is of. */
  readonly count: string;
  /** `null`: it cannot be told. */
  readonly percent: number | null;
}

/** Rows of a count, a percentage and the bar of it; the bars of a table all run from 0 to 100 %. */
export function RateTable({ labelledBy, head, rows, untold }: {
  /** Id of the heading that names the table. */
  readonly labelledBy: string;
  /** The names of the columns; the percentage and its bar are one. */
  readonly head: readonly [string, string, string];
  readonly rows: readonly RateRow[];
  /** Stands in place of a percentage that cannot be told. */
  readonly untold: string;
}) {
  return (
    <table className="labTable" aria-labelledby={labelledBy}>
      <colgroup>
        <col className="labColName" />
        <col className="labColCount" />
        <col className="labColPercent" />
        <col />
      </colgroup>
      <thead>
        <tr>
          {head.map((name, column) =>
            name === "" ? (
              <td key={column} />
            ) : (
              <th key={column} scope="col" colSpan={column === 2 ? 2 : undefined}>
                {name}
              </th>
            )
          )}
        </tr>
      </thead>
      <tbody>
        {rows.map(({ name, count, percent }) => (
          <tr key={name}>
            <th scope="row">{name}</th>
            <td>{count}</td>
            {percent === null ? (
              <td colSpan={2} data-untold>
                {untold}
              </td>
            ) : (
              <>
                <td>{percent}%</td>
                <td>
                  <span className="labBar">
                    <span style={{ width: `${percent}%` }} />
                  </span>
                </td>
              </>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
