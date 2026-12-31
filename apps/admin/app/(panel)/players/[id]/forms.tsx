"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import { notDone, OPEN_AGAIN, whyText } from "@/lib/answer";
import { apiAdjustCoins, apiBanPlayer, apiCorrectStats, apiDeletePlayer, apiExportPlayer, apiForceResetPassword, apiSendResetEmail, apiUpdateAccount, type BanInput, type BanKind } from "@/lib/api";
import { deleteErrorText } from "@/lib/cup";
import { downloadText } from "@/lib/download";
import { usePress } from "@/lib/usePress";

import { StatusLine } from "../../StatusLine";

/** Phase 2.1 — edit display name / email / avatar. Only changed fields are sent. */
export function EditAccountForm({
  id,
  username,
  email,
  avatar,
  onChanged
}: {
  id: string;
  username: string;
  email: string;
  avatar: string;
  onChanged: () => Promise<void>;
}) {
  const [name, setName] = useState(username);
  const [mail, setMail] = useState(email);
  const [av, setAv] = useState(avatar);
  const { status, press, complain } = usePress();

  async function save(): Promise<void> {
    const patch: { displayName?: string; email?: string; avatar?: string } = {};
    if (name !== username) patch.displayName = name;
    if (mail !== email) patch.email = mail;
    if (av !== avatar) patch.avatar = av;
    if (Object.keys(patch).length === 0) {
      complain("No changes.");
      return;
    }
    await press(() => apiUpdateAccount(id, patch), { onDone: () => "Account updated.", whyNot: notDone(OPEN_AGAIN), reload: onChanged });
  }

  return (
    <section>
      <h2>Edit account</h2>
      <div className="formGrid">
        <label>
          Display name
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          Email
          <input value={mail} onChange={(e) => setMail(e.target.value)} />
        </label>
        <label>
          Avatar (preset id)
          <input value={av} onChange={(e) => setAv(e.target.value)} />
        </label>
      </div>
      <button type="button" onClick={() => void save()} disabled={status === "busy"}>
        Save changes
      </button>
      <StatusLine status={status} />
    </section>
  );
}

/** Phase 2.2 — correct the user_stats aggregate (wins/losses). Reason is mandatory. */
export function CorrectStatsForm({
  id,
  wins,
  losses,
  onChanged
}: {
  id: string;
  wins: number;
  losses: number;
  onChanged: () => Promise<void>;
}) {
  const [w, setW] = useState(String(wins));
  const [l, setL] = useState(String(losses));
  const [reason, setReason] = useState("");
  const { status, press, complain } = usePress();

  async function save(): Promise<void> {
    const wn = Number(w);
    const ln = Number(l);
    if (!Number.isInteger(wn) || !Number.isInteger(ln) || wn < 0 || ln < 0) {
      complain("Wins/losses must be non-negative integers.");
      return;
    }
    if (reason.trim() === "") {
      complain("Reason is required.");
      return;
    }
    await press(() => apiCorrectStats(id, { wins: wn, losses: ln, reason: reason.trim() }), {
      onDone: () => {
        setReason("");
        return "Stats corrected.";
      },
      whyNot: notDone(OPEN_AGAIN),
      reload: onChanged
    });
  }

  return (
    <section>
      <h2>Correct stats</h2>
      <p className="muted">Sets the MP aggregate (games = wins + losses). Per-game history is kept.</p>
      <div className="formGrid">
        <label>
          Wins
          <input value={w} onChange={(e) => setW(e.target.value)} inputMode="numeric" />
        </label>
        <label>
          Losses
          <input value={l} onChange={(e) => setL(e.target.value)} inputMode="numeric" />
        </label>
        <label>
          Reason
          <input value={reason} onChange={(e) => setReason(e.target.value)} />
        </label>
      </div>
      <button type="button" onClick={() => void save()} disabled={status === "busy"}>
        Save stats
      </button>
      <StatusLine status={status} />
    </section>
  );
}

/** Phase 2.3 — adjust coin balance (+ grant / − deduct). Reason mandatory; idempotent. */
export function AdjustCoinsForm({
  id,
  balance,
  onChanged
}: {
  id: string;
  balance: number;
  onChanged: () => Promise<void>;
}) {
  const [delta, setDelta] = useState("");
  const [reason, setReason] = useState("");
  /** The idempotency key of each amount that is not known to be done: pressed again it is the same adjustment. Once it is done, the next is a new one. */
  const undecided = useRef(new Map<number, string>());
  const { status, press, complain } = usePress();

  async function apply(): Promise<void> {
    const d = Number(delta);
    if (!Number.isInteger(d) || d === 0) {
      complain("Delta must be a non-zero integer.");
      return;
    }
    if (reason.trim() === "") {
      complain("Reason is required.");
      return;
    }
    const adjustmentId = undecided.current.get(d) ?? crypto.randomUUID();
    undecided.current.set(d, adjustmentId);
    const adjust = async () => {
      const answer = await apiAdjustCoins(id, { delta: d, reason: reason.trim(), adjustmentId });
      if (answer.kind === "view") undecided.current.delete(d);
      return answer;
    };
    await press(adjust, {
      onDone: ({ applied, balance: now }) => {
        setDelta("");
        setReason("");
        return `${applied ? "New balance" : "No change (already applied). Balance"}: ${now.toLocaleString("en-US")}`;
      },
      whyNot: notDone("The same amount applied again counts once.", (code) => (code === "insufficient_balance" ? "Would make balance negative." : `Failed: ${code}`)),
      reload: onChanged
    });
  }

  return (
    <section>
      <h2>Adjust coins</h2>
      <p className="muted">Current balance: {balance.toLocaleString("en-US")}. Balance cannot go below 0.</p>
      <div className="formGrid">
        <label>
          Delta (+grant / −deduct)
          <input value={delta} onChange={(e) => setDelta(e.target.value)} inputMode="numeric" />
        </label>
        <label>
          Reason
          <input value={reason} onChange={(e) => setReason(e.target.value)} />
        </label>
      </div>
      <button type="button" onClick={() => void apply()} disabled={status === "busy"}>
        Apply adjustment
      </button>
      <StatusLine status={status} />
    </section>
  );
}

/** Phase 2.1 — password reset: soft (email link) or hard (revoke sessions + email). */
export function ResetPasswordForm({ id, hasEmail }: { id: string; hasEmail: boolean }) {
  const { status, press } = usePress();

  const run = (kind: "soft" | "hard"): Promise<void> =>
    press(() => (kind === "soft" ? apiSendResetEmail(id) : apiForceResetPassword(id)), {
      onDone: () => (kind === "soft" ? "Reset email sent." : "Sessions revoked + reset email sent."),
      whyNot: notDone("Open Audit to see.")
    });

  return (
    <section>
      <h2>Password reset</h2>
      {!hasEmail ? (
        <p className="muted">This account has no email; password reset is unavailable.</p>
      ) : null}
      <div className="btnRow">
        <button
          type="button"
          className="secondary"
          onClick={() => void run("soft")}
          disabled={!hasEmail || status === "busy"}
        >
          Send reset email
        </button>
        <button
          type="button"
          className="danger"
          onClick={() => void run("hard")}
          disabled={!hasEmail || status === "busy"}
        >
          Force reset (revoke sessions)
        </button>
      </div>
      <StatusLine status={status} />
    </section>
  );
}

/** Phase 3.1 — ban this account (revokes sessions + disconnects WS + emails the user). */
export function BanPlayerForm({ id }: { id: string }) {
  const [reason, setReason] = useState("");
  const [kind, setKind] = useState<BanKind>("permanent");
  const [days, setDays] = useState("7");
  const { status, press, complain } = usePress();

  async function ban(): Promise<void> {
    if (reason.trim() === "") {
      complain("Reason is required.");
      return;
    }
    const d = Number(days);
    if (kind === "temporary" && (!Number.isInteger(d) || d < 1)) {
      complain("Duration (days) must be a positive integer.");
      return;
    }
    const input: BanInput = { reason: reason.trim(), kind, ...(kind === "temporary" ? { durationDays: d } : {}) };
    await press(() => apiBanPlayer(id, input), {
      onDone: () => {
        setReason("");
        return "Account banned (sessions revoked).";
      },
      whyNot: notDone("Open Bans to see.", (code) => (code === "already_banned" ? "Account is already banned." : `Failed: ${code}`))
    });
  }

  return (
    <section>
      <h2>Ban account</h2>
      <p className="muted">Blocks login + WebSocket for this account and revokes active sessions.</p>
      <div className="formGrid">
        <label>
          Reason
          <input value={reason} onChange={(e) => setReason(e.target.value)} />
        </label>
        <label>
          Kind
          <select value={kind} onChange={(e) => setKind(e.target.value as BanKind)}>
            <option value="permanent">Permanent</option>
            <option value="temporary">Temporary</option>
          </select>
        </label>
        {kind === "temporary" ? (
          <label>
            Duration (days)
            <input value={days} onChange={(e) => setDays(e.target.value)} inputMode="numeric" />
          </label>
        ) : null}
      </div>
      <button type="button" className="danger" onClick={() => void ban()} disabled={status === "busy"}>
        Ban account
      </button>
      <StatusLine status={status} />
    </section>
  );
}

/** Phase 4B.2 — export full data + irreversible hard-delete (confirm by typing the username). */
export function DangerZoneForm({ id, username, onChanged }: { id: string; username: string; onChanged: () => Promise<void> }) {
  const router = useRouter();
  const [confirm, setConfirm] = useState("");
  const { status, press, complain } = usePress();

  const exportData = (): Promise<void> =>
    press(() => apiExportPlayer(id), {
      onDone: (data) => {
        downloadText(`player-${id}.json`, JSON.stringify(data, null, 2), "application/json");
        return "Export downloaded.";
      },
      whyNot: (why) => `Export failed. ${whyText(why)}`
    });

  async function remove(): Promise<void> {
    if (confirm !== username) {
      complain(`Type "${username}" to confirm deletion.`);
      return;
    }
    let isGone = false;
    await press(() => apiDeletePlayer(id), {
      onDone: () => {
        isGone = true;
        router.replace("/players");
        return "Account deleted.";
      },
      whyNot: notDone(OPEN_AGAIN, deleteErrorText),
      reload: async () => (isGone ? undefined : onChanged())
    });
  }

  return (
    <section>
      <h2>Danger zone</h2>
      <p className="muted">
        Export the full account data (JSON), or permanently delete it. Deletion cascades all data and
        anonymizes this player in match replays; a full snapshot is saved to the audit log first.
      </p>
      <div className="btnRow">
        <button type="button" className="secondary" onClick={() => void exportData()} disabled={status === "busy"}>
          Export data
        </button>
      </div>
      <label>
        Type the display name “{username}” to confirm deletion
        <input value={confirm} onChange={(e) => setConfirm(e.target.value)} />
      </label>
      <button
        type="button"
        className="danger"
        onClick={() => void remove()}
        disabled={status === "busy" || confirm !== username}
      >
        Permanently delete account
      </button>
      <StatusLine status={status} />
    </section>
  );
}
