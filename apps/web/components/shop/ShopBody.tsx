import type { ReactNode, Ref } from "react";

import type { AppStrings } from "../../lib/i18n";
import { CloseIcon } from "../ui/CloseIcon";
import { IconButton } from "../ui/IconButton";

/**
 * What every section of the store is laid out on: its things, which scroll, and the
 * one picked, beside them or on a phone in a strip under them, with a button to put
 * it away.
 */
export function ShopBody({ ref, labels: t, phone, notice, panel, onPutAway, children }: {
  readonly ref: Ref<HTMLDivElement>;
  readonly labels: AppStrings;
  readonly phone: boolean;
  /** What went well. */
  readonly notice: ReactNode;
  /** Null: nothing is picked. */
  readonly panel: { readonly name: string; readonly content: ReactNode } | null;
  readonly onPutAway: () => void;
  readonly children: ReactNode;
}) {
  return (
    <div className="shopBody" ref={ref}>
      <div className="shopScroll">{children}</div>
      {panel === null ? null : (
        <aside className="shopPanel" aria-label={panel.name}>
          {panel.content}
          {phone ? (
            <IconButton className="shopPanelClose" size="sm" label={`${t.close}: ${panel.name}`} onClick={onPutAway}>
              <CloseIcon />
            </IconButton>
          ) : null}
        </aside>
      )}
      <div className="shopNotice" role="status">{typeof notice === "string" ? <span>{notice}</span> : notice}</div>
    </div>
  );
}
