/** Page by page; `page` counts from 0. Nothing when there is only one. */
export function Pager({ page, hasNext, busy = false, onPage }: { readonly page: number; readonly hasNext: boolean; readonly busy?: boolean; readonly onPage: (page: number) => void }) {
  if (page === 0 && !hasNext) return null;
  return (
    <div className="pager">
      <button type="button" className="secondary" disabled={busy || page === 0} onClick={() => onPage(page - 1)}>
        Prev
      </button>
      <span className="muted">page {page + 1}</span>
      <button type="button" className="secondary" disabled={busy || !hasNext} onClick={() => onPage(page + 1)}>
        Next
      </button>
    </div>
  );
}
