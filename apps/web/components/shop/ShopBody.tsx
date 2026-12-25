import { useCallback, useState, type CSSProperties, type ReactNode, type Ref } from "react";

import { dropUnder, PLACES, type PlaceName } from "../../lib/decor/places";
import type { AppStrings } from "../../lib/i18n";
import { Decor } from "../decor/Decor";
import { CloseIcon } from "../ui/CloseIcon";
import { IconButton } from "../ui/IconButton";

/**
 * What every section of the store is laid out on: its things, which scroll, and the
 * one picked, beside them or on a phone in a strip under them, with a button to put
 * it away. In what the things leave empty stands the decor of their shelf.
 */
export function ShopBody({ ref, labels: t, phone, shelf, panel, onPutAway, children }: {
  readonly ref: Ref<HTMLDivElement>;
  readonly labels: AppStrings;
  readonly phone: boolean;
  /** The decor behind the things, which are then one element. Undefined: none, or it is not known yet what they are. */
  readonly shelf?: PlaceName | undefined;
  /** Null: nothing is picked. */
  readonly panel: { readonly name: string; readonly content: ReactNode } | null;
  readonly onPutAway: () => void;
  readonly children: ReactNode;
}) {
  const { measure, drop } = useRoomUnder(shelf);
  const hasRoom = typeof drop === "number";
  return (
    <div className="shopBody" ref={ref} data-roomy={hasRoom || undefined} style={hasRoom ? ({ "--shelf-drop": `${drop}px` } as CSSProperties) : undefined}>
      <div className="shopScroll" ref={measure}>{children}</div>
      {panel === null ? null : (
        <aside className="shopPanel" aria-label={panel.name}>
          {panel.content}
          {phone ? (
            <IconButton className="shopPanelClose" size="sm" label={`${t.close}: ${panel.name}`} onClick={onPutAway}>
              <CloseIcon />
            </IconButton>
          ) : (
            <div className="shopPanelRest">
              <Decor place="storePanel" full={false} />
            </div>
          )}
        </aside>
      )}
      {shelf === undefined || drop === undefined ? null : <Decor place={shelf} full={!hasRoom} />}
      {panel === null ? null : <Decor place="storePicked" full={false} />}
    </div>
  );
}

/** How far the object of a shelf goes down to stand under the things on it; null: it has no room there, undefined: not measured yet. */
function useRoomUnder(shelf: PlaceName | undefined) {
  const [drop, setDrop] = useState<number | null>();
  const measure = useCallback(
    (column: HTMLDivElement | null) => {
      if (column === null || shelf === undefined) return;
      const things = column.firstElementChild as HTMLElement;
      // Not by what is on the screen now: the window grows as it opens, and the column scrolls.
      const observer = new ResizeObserver(() =>
        setDrop(dropUnder(PLACES[shelf], [column.offsetWidth, column.offsetHeight], things.offsetTop + things.offsetHeight - column.offsetTop) ?? null)
      );
      observer.observe(column);
      observer.observe(things);
      return () => observer.disconnect();
    },
    [shelf]
  );
  return { measure, drop };
}
