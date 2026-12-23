"use client";

import { cup as shared, type cup } from "@domino-poker/shared";
import { useCallback, useEffect, useState } from "react";

import { fetchCupPatrons } from "../../lib/cup/cupApi";
import type { CupFormat } from "../../lib/cup/format";
import type { CupModel } from "../../lib/cup/model";
import type { CupTexts } from "../../lib/cup/texts";
import { getAppStrings } from "../../lib/i18n";
import { PATRON_SEAL } from "../../lib/store/shopArt";
import { formatNumber } from "../../lib/text/format";
import { Dialog } from "../Dialog";
import { Button } from "../ui/Button";
import { CloseIcon } from "../ui/CloseIcon";
import { IconButton } from "../ui/IconButton";
import { PlayerWindows } from "../profile/PlayerWindows";
import { CupPlayerAvatar, GoneAvatar } from "./CupPlayerAvatar";

type PatronRow = cup.TopPatrons["top"][number];

interface PatronsProps {
  readonly cup: CupModel;
  readonly viewerId: string | null;
  readonly t: CupTexts;
  readonly f: CupFormat;
}

/** Under the prizes: who gave to them, and the way to give. A phone shows only the faces (styles/cup.css). */
export function CupPatrons({ cup: model, viewerId, t, f, onGive, onShowAll }: PatronsProps & {
  readonly onGive: () => void;
  readonly onShowAll: () => void;
}) {
  const { patrons, takesDonations, donated } = model;
  if (patrons === null && !takesDonations) return null;
  const isShown = patrons?.top.some((row) => isMine(row, viewerId)) === true;
  return (
    <section className="cupPatrons" aria-labelledby="cup-patrons-title">
      <h3 id="cup-patrons-title">
        <img className="patronBadge" src={PATRON_SEAL} alt="" draggable={false} />
        {t("patTitle")}
      </h3>
      {patrons === null ? (
        <p className="cupPatronsNone">{t("patNone")}</p>
      ) : (
        <div className="cupPatronsTop">
          <PatronList rows={patrons.top} viewerId={viewerId} size={22} f={f} />
          <button type="button" className="cupPatronsAll" data-more={patrons.count > patrons.top.length || undefined} onClick={onShowAll}>
            {t("patShowAll", { count: patrons.count })}
          </button>
        </div>
      )}
      {donated === null ? null : (
        <p className="cupPatronsMine" data-shown={isShown || undefined}>
          {t("patYouGave", { amount: donated })}
        </p>
      )}
      {takesDonations ? (
        <Button className="cupAction cupPatronsGive" variant="secondary" onClick={onGive}>
          {t("patBecome")}
        </Button>
      ) : null}
    </section>
  );
}

const isMine = (row: PatronRow, viewerId: string | null): boolean => !("gone" in row) && row.publicKey === viewerId;

function PatronList({ rows, viewerId, size, f }: { readonly rows: readonly PatronRow[]; readonly viewerId: string | null; readonly size: number; readonly f: CupFormat }) {
  return (
    <ol className="cupPatronList">
      {rows.map((row, index) => (
        <li key={index} data-mine={isMine(row, viewerId) || undefined}>
          {"gone" in row ? <GoneAvatar size={size} /> : <CupPlayerAvatar player={{ u: row.publicKey, n: row.name, a: row.avatar }} size={size} own={isMine(row, viewerId)} />}
          <span className="cupPatronName">{row.name}</span>
          <b>{formatNumber(f.locale, row.amount)}</b>
        </li>
      ))}
    </ol>
  );
}

const TITLE_ID = "cup-patrons-dialog-title";
const NO_SOUND = (): void => undefined;

/** Everyone who gave. The first of them are known and stand there until the rest have come. */
export function CupPatronsDialog({ cup: model, viewerId, t, f, onClose }: PatronsProps & { readonly onClose: () => void }) {
  const labels = getAppStrings(f.locale);
  const { id } = model;
  const count = model.patrons?.count ?? 0;
  const [all, setAll] = useState<readonly PatronRow[] | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");

  const load = useCallback(async (): Promise<void> => {
    setStatus("loading");
    const list = await fetchCupPatrons();
    if (list !== null && list.cupId === id) setAll(list.patrons);
    setStatus(list === null ? "failed" : "ready");
  }, [id]);
  // Again when somebody else gives.
  useEffect(() => {
    if (count > shared.TOP_PATRONS) void load();
  }, [load, count]);

  const top = model.patrons?.top ?? [];
  const rows = all === null || count <= top.length ? top : all;
  return (
    <PlayerWindows labels={labels} playClick={NO_SOUND} inPlace>
      <Dialog ariaLabelledBy={TITLE_ID} className="alertDialog cupConfirm cupPatronsDialog" onEscape={onClose}>
        <header className="cupDialogHead">
          <h2 id={TITLE_ID}>{t("patTitle")}</h2>
          <IconButton size="sm" label={labels.close} onClick={onClose}>
            <CloseIcon />
          </IconButton>
        </header>
        <div className="cupPatronsScroll" aria-busy={status === "loading" && rows.length < count}>
          {rows.length === 0 ? <p className="cupPatronsNone">{t("patNone")}</p> : <PatronList rows={rows} viewerId={viewerId} size={30} f={f} />}
        </div>
        {status === "failed" ? (
          <div className="cupPatronsFailed" role="alert">
            <span>{t("listFailed")}</span>
            <Button className="cupAction" variant="text" size="sm" onClick={() => void load()}>
              {t("retry")}
            </Button>
          </div>
        ) : null}
      </Dialog>
    </PlayerWindows>
  );
}
