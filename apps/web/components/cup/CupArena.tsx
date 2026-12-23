"use client";

import { useCallback, useContext, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";

import type { cup as shared } from "@domino-poker/shared";

import { frameTop } from "../../lib/appFrame";
import type { CupCommand } from "../../lib/cup/cupApi";
import { cupFormat } from "../../lib/cup/format";
import { failureText, refusalText, staleText } from "../../lib/cup/problemText";
import { cupRules } from "../../lib/cup/rulesDoc";
import { cupTexts, type CupTexts } from "../../lib/cup/texts";
import type { UseCup } from "../../lib/cup/useCup";
import { withTableAction, youBar, type YouAction } from "../../lib/cup/youBar";
import type { CupTab } from "../../lib/cup/useCupArena";
import type { CupTableApi } from "../../lib/cup/table/useCupTable";
import { noticeText } from "../../lib/cup/table/tableWords";
import type { Locale } from "../../lib/i18n";
import { Button } from "../ui/Button";
import { panelId, tabId, Tabs } from "../ui/Tabs";
import { Presence, PresenceContext } from "../usePresence";
import { WheelDock } from "../WheelDock";

import { ownTable } from "../../lib/cup/ownTable";

import { CupChampions } from "./CupChampions";
import { CupRegisterConfirm, CupWithdrawConfirm } from "./CupConfirm";
import { CupDonateDialog } from "./CupDonate";
import { CupOverview } from "./CupOverview";
import { CupPatronsDialog } from "./CupPatrons";
import { CupOwnAvatar } from "./CupPlayerAvatar";
import { CupPlayers } from "./CupPlayers";
import { CupRules } from "./CupRules";
import { CupStatusBar } from "./CupStatusBar";
import { CupTablesTab } from "./CupTablesTab";

type Opened = "register" | "withdraw" | "donate" | "patrons";

const TABS_BASE = "cup";

/** Where the arena grows from and the dock flies from, measured as it opens. */
export interface ArenaOrigin {
  /** The branch that was pressed, in the window. */
  readonly branch: DOMRect | null;
  /** The wheel, or the compact lobby's logo, in the window. */
  readonly wheel: DOMRect | null;
}

/**
 * The cup's own layer over the lobby: a header with the cup's state and its
 * pages, the bar that says what happens to the one who looks, and the page.
 * The lobby's wheel docks into its corner and leads back.
 */
export function CupArena({
  cup,
  locale,
  cancelLabel,
  viewer,
  origin,
  tab,
  onTab: setTab,
  table,
  onClose,
  onLogin,
  onOpenStore
}: {
  readonly cup: UseCup;
  readonly locale: Locale;
  /** The app's own word for "Cancel". */
  readonly cancelLabel: string;
  /** The signed-in account, or null for a guest. */
  readonly viewer: { readonly id: string; readonly name: string; readonly avatarSrc: string } | null;
  readonly origin: ArenaOrigin;
  readonly tab: CupTab;
  readonly onTab: (tab: CupTab) => void;
  /** The cup's tables: the way to the player's own and to watching others; null in tests without one. */
  readonly table: CupTableApi | null;
  readonly onClose: () => void;
  readonly onLogin: () => void;
  readonly onOpenStore: () => void;
}) {
  const { data, pending, serverNow, refresh, send, donate, live } = cup;
  const presence = useContext(PresenceContext);
  const t = useMemo(() => cupTexts(locale), [locale]);
  const f = useMemo(() => cupFormat(locale), [locale]);
  const [confirm, setConfirm] = useState<Opened | null>(null);
  const [problem, setProblem] = useState<{ readonly where: "bar" | "dialog"; readonly text: string } | null>(null);
  const [retrying, setRetrying] = useState(false);
  const section = useRef<HTMLElement | null>(null);
  const model = data.status === "ready" ? data.cup : null;

  // The answer to a retry, whatever it is, ends the retry.
  useEffect(() => setRetrying(false), [data]);

  // Focus moves into the layer as it opens: to its pages, or to the way back.
  useEffect(() => {
    const root = section.current;
    const first = root?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]') ?? root?.querySelector<HTMLElement>(".cupDock");
    first?.focus({ preventScroll: true });
  }, []);

  // Escape closes the layer, unless a dialog is open over it: then it is the dialog's.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape" && !event.defaultPrevented && document.querySelector('[aria-modal="true"]') === null) {
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const reserve = useTopBarReserve();

  const run = useCallback(
    async (command: CupCommand, where: "bar" | "dialog"): Promise<void> => {
      if (model === null) return;
      setProblem(null);
      const result = await send(command);
      switch (result.kind) {
        case "done":
          setConfirm(null);
          return;
        case "refused":
          // The cup is not what the dialog was opened for: it closes, and the bar says why.
          setConfirm(null);
          setProblem({ where: "bar", text: refusalText(result.code, model, t) });
          return;
        case "failed":
          setProblem({ where, text: failureText(result.failure, t) });
          return;
        case "busy":
          return;
      }
    },
    [model, send, t]
  );

  const open = (window: Opened): void => {
    setProblem(null);
    setConfirm(window);
  };
  const closeDonate = useCallback(() => setConfirm((now) => (now === "donate" ? null : now)), []);

  const onAction = (action: YouAction): void => {
    setProblem(null);
    switch (action) {
      case "login":
        return onLogin();
      case "store":
        return onOpenStore();
      case "register":
      case "withdraw":
        return setConfirm(action);
      case "check-in":
        void run("check-in", "bar");
        return;
      case "table":
        table?.open();
    }
  };

  const retry = (): void => {
    setRetrying(true);
    refresh();
  };

  const closing = presence === "closing";
  const style = { ...originStyle(origin), ...(reserve === null ? {} : { "--cup-top-reserve": `${reserve}px` }) } as CSSProperties;
  const barProblem = problem?.where === "bar" ? problem.text : null;
  const dialogProblem = problem?.where === "dialog" ? problem.text : null;

  return (
    <>
      <section
        ref={section}
        className="cupArena"
        data-state={presence}
        style={style}
        aria-labelledby="cup-arena-title"
        inert={closing}
      >
        <WheelDock label={t("backToLobby")} caption={t("lobby")} onClick={onClose} />

        <div className="cupStage">
          <div className="cupPanel">
            <header className="cupHead">
              <h2 id="cup-arena-title">{t("title")}</h2>
              {model !== null && model.week !== null ? <span className="cupWeek">{t("week", { week: String(model.week) })}</span> : null}
              {model !== null ? (
                <span className="cupChip" data-phase={model.phase}>
                  {isLive(model.phase) ? <i className="cupLiveDot" /> : null}
                  {chipText(model.phase, t)}
                </span>
              ) : null}
              {/* While the link holds, the phase chip already says the cup is live: only its loss is told. */}
              {live !== null && (live.link === "lost" || live.link === "stopped" || live.link === "connecting") ? (
                <span className="cupLink" data-link={live.link} role="status">
                  {t("liveOff")}
                </span>
              ) : null}
              <Tabs
                base={TABS_BASE}
                className="cupTabs"
                label={t("tabsLabel")}
                tabs={[
                  { id: "overview", label: t("tabOverview") },
                  ...(live === null
                    ? []
                    : [
                        { id: "tables" as const, label: t("tabTables") },
                        { id: "players" as const, label: t("tabPlayers") },
                        { id: "champions" as const, label: t("tabChampions") }
                      ]),
                  { id: "rules", label: t("tabRules") }
                ]}
                selected={tab}
                onSelect={setTab}
              />
            </header>

            <div className="cupBody">
              {model !== null ? (
                <CupStatusBar
                  bar={withTableAction(youBar(model, t, f, live === null ? null : ownTable(model, live.state)), table?.canGo ?? false, t)}
                  viewer={viewer}
                  t={t}
                  now={serverNow}
                  pending={pending}
                  problem={barProblem}
                  onAction={onAction}
                />
              ) : data.status === "loading" ? (
                <div className="cupYou cupYouWaiting" aria-hidden="true">
                  {viewer !== null ? <CupOwnAvatar src={viewer.avatarSrc} size={38} /> : null}
                  <div className="cupYouWords">
                    <i />
                    <i />
                  </div>
                </div>
              ) : null}

              {table?.notice != null ? (
                <p className="cupTableNotice" role="status">
                  {noticeText(table.notice, t)}
                </p>
              ) : null}

              <div
                className="cupPane"
                id={panelId(TABS_BASE, tab)}
                role="tabpanel"
                aria-labelledby={tabId(TABS_BASE, tab)}
                tabIndex={0}
                data-tab={tab}
              >
                {tab === "rules" ? (
                  <CupRules sections={cupRules(t, f, model ?? undefined)} />
                ) : tab === "players" && live !== null ? (
                  <CupPlayers cupId={model?.id ?? ""} live={live} viewerId={viewer?.id ?? null} t={t} f={f} />
                ) : tab === "champions" && live !== null ? (
                  <CupChampions live={live} viewerId={viewer?.id ?? null} t={t} f={f} />
                ) : tab === "tables" && live !== null && model !== null ? (
                  <CupTablesTab
                    cup={model}
                    live={live}
                    viewerId={viewer?.id ?? null}
                    t={t}
                    f={f}
                    {...(table === null
                      ? {}
                      : {
                          onOpenTable: (stage: number, tableNo: number, own: boolean) => (own ? table.open() : table.watch(stage, tableNo)),
                          canOpenOwn: table.state.seat !== null
                        })}
                  />
                ) : model !== null ? (
                  <CupOverview
                    cup={model}
                    t={t}
                    f={f}
                    now={serverNow}
                    patrons={{ viewerId: viewer?.id ?? null, onGive: () => (viewer === null ? onLogin() : open("donate")), onShowAll: () => open("patrons") }}
                  />
                ) : data.status === "failed" ? (
                  <div className="cupLoadFailed" role="alert">
                    <b>{t("loadFailedTitle")}</b>
                    <p>{data.failure === "offline" ? t("loadFailedOffline") : t("loadFailedServer")}</p>
                    <Button className="cupAction" variant="secondary" loading={retrying} onClick={retry}>
                      {t("retry")}
                    </Button>
                  </div>
                ) : (
                  <CupSkeleton label={t("loading")} />
                )}
              </div>

              {data.status === "ready" && data.stale !== null ? (
                <div className="cupStale" role="status">
                  <span>{staleText(data.stale, t)}</span>
                  <Button className="cupAction" variant="text" size="sm" loading={retrying} onClick={retry}>
                    {t("retry")}
                  </Button>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </section>

      <Presence open={confirm === "register" && model !== null}>
        {model !== null ? (
          <CupRegisterConfirm
            cup={model}
            t={t}
            f={f}
            cancelLabel={cancelLabel}
            busy={pending !== null}
            problem={dialogProblem}
            onConfirm={() => void run("register", "dialog")}
            onCancel={() => setConfirm(null)}
          />
        ) : null}
      </Presence>
      <Presence open={confirm === "withdraw" && model !== null}>
        {model !== null ? (
          <CupWithdrawConfirm
            cup={model}
            t={t}
            busy={pending !== null}
            problem={dialogProblem}
            onConfirm={() => void run("withdraw", "dialog")}
            onCancel={() => setConfirm(null)}
          />
        ) : null}
      </Presence>
      <Presence open={confirm === "donate" && model !== null}>
        {model !== null ? <CupDonateDialog cup={model} t={t} f={f} sending={pending === "donate"} onGive={donate} onClose={closeDonate} /> : null}
      </Presence>
      <Presence open={confirm === "patrons" && model !== null}>
        {model !== null ? <CupPatronsDialog cup={model} viewerId={viewer?.id ?? null} t={t} f={f} onClose={() => setConfirm(null)} /> : null}
      </Presence>
    </>
  );
}

const isLive = (phase: shared.CupPhase): boolean => phase === "check_in" || phase === "starting" || phase === "running";

function chipText(phase: shared.CupPhase, t: CupTexts): string {
  switch (phase) {
    case "registration":
      return t("chipRegistration");
    case "check_in":
      return t("chipCheckIn");
    case "starting":
      return t("chipStarting");
    case "running":
      return t("chipLive");
    case "finished":
      return t("chipFinished");
    case "cancelled":
      return t("chipCancelled");
  }
}

/** The shape of the page while the cup is on its way. */
function CupSkeleton({ label }: { readonly label: string }) {
  return (
    <div className="cupSkeleton" role="status" aria-busy="true">
      <span className="srOnly">{label}</span>
      {[0, 1, 2].map((column) => (
        <div className="cupCol" key={column} aria-hidden="true">
          <i data-w="40" />
          <i data-w="80" data-tall="" />
          <i data-w="60" />
          <i data-w="90" />
          <i data-w="70" />
        </div>
      ))}
    </div>
  );
}

/** Where the layer's opening starts, as custom properties its style sheet animates from. */
function originStyle(origin: ArenaOrigin): Record<string, string> {
  const style: Record<string, string> = {};
  if (typeof window === "undefined") return style;
  const { branch, wheel } = origin;
  // The layer begins under a bar at the window's top, where there is one.
  const top = frameTop();
  if (branch !== null) {
    const right = window.innerWidth - branch.right;
    const bottom = window.innerHeight - branch.bottom;
    style["--cup-from"] = `inset(${px(branch.top - top)} ${px(right)} ${px(bottom)} ${px(branch.left)} round ${px(branch.width / 2)})`;
  }
  if (wheel !== null) {
    style["--cup-wheel-x"] = px(wheel.left + wheel.width / 2);
    style["--cup-wheel-y"] = px(wheel.top - top + wheel.height / 2);
    style["--cup-wheel-d"] = px(wheel.width);
  }
  return style;
}

const px = (value: number): string => `${Math.max(0, Math.round(value))}px`;

/**
 * The room the lobby's top bar takes from the window's right edge. The bar
 * stays usable above the layer, so the layer's header keeps clear of it; the
 * bar has a button more for a signed-in account, so it is measured.
 */
function useTopBarReserve(): number | null {
  const [reserve, setReserve] = useState<number | null>(null);
  useEffect(() => {
    const bar = document.querySelector<HTMLElement>(".lobbyTopBar");
    if (bar === null) return;
    const measure = (): void => {
      const first = bar.firstElementChild;
      setReserve(first === null ? 0 : Math.max(0, Math.round(window.innerWidth - first.getBoundingClientRect().left)));
    };
    measure();
    const mutations = new MutationObserver(measure);
    mutations.observe(bar, { childList: true });
    window.addEventListener("resize", measure);
    return () => {
      mutations.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);
  return reserve;
}
