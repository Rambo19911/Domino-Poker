import { Fragment, type ReactNode } from "react";

export interface Column<Row> {
  readonly label: string;
  readonly cell: (row: Row) => ReactNode;
}

/**
 * A table with more columns than a phone is wide: there each row is a block, and each cell
 * stands beside the name of its column. The roles say it is a table also where it is drawn as blocks.
 */
export function StackTable<Row>({
  columns,
  rows,
  keyOf,
  rowClass,
  under
}: {
  readonly columns: readonly Column<Row>[];
  readonly rows: readonly Row[];
  readonly keyOf: (row: Row) => string;
  readonly rowClass?: (row: Row) => string | undefined;
  /** What is shown under a row, over its whole width; `null`: nothing. */
  readonly under?: (row: Row) => ReactNode;
}) {
  return (
    <table className="stack" role="table">
      <thead role="rowgroup">
        <tr role="row">
          {columns.map(({ label }) => (
            <th key={label} role="columnheader">
              {label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody role="rowgroup">
        {rows.map((row) => {
          const more = under?.(row) ?? null;
          return (
            <Fragment key={keyOf(row)}>
              <tr role="row" className={rowClass?.(row)}>
                {columns.map(({ label, cell }) => (
                  <td key={label} data-label={label} role="cell">
                    {cell(row)}
                  </td>
                ))}
              </tr>
              {more === null ? null : (
                <tr role="row" className="stackUnder">
                  <td colSpan={columns.length} role="cell">
                    {more}
                  </td>
                </tr>
              )}
            </Fragment>
          );
        })}
      </tbody>
    </table>
  );
}
