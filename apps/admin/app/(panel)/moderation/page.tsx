"use client";

import { useState } from "react";

import { notDone, OPEN_AGAIN, type Known } from "@/lib/answer";
import {
  apiAddBlockedWord,
  apiAnnounce,
  apiListBlockedWords,
  apiRemoveBlockedWord
} from "@/lib/api";
import { useAnswer } from "@/lib/useAnswer";
import { usePress } from "@/lib/usePress";

import { Answered } from "../Answered";
import { PageHead } from "../PageHead";
import { StatusLine } from "../StatusLine";

/**
 * Chat moderation (Phase 3.2). Admin-editable blocked-word list (server
 * replaces matches with **** in lobby chat) + an announcement form (posts as "Admin").
 */
export default function ModerationPage() {
  const [known, reload] = useAnswer("", apiListBlockedWords);

  return (
    <>
      <PageHead title="Chat moderation" />
      <BlockedWordsPanel known={known} onChanged={reload} />
      <AnnouncePanel />
    </>
  );
}

function BlockedWordsPanel({
  known,
  onChanged
}: {
  known: Known<{ readonly words: readonly string[] }>;
  onChanged: () => Promise<void>;
}) {
  const [word, setWord] = useState("");
  const { status, press, complain } = usePress();

  async function add(): Promise<void> {
    if (word.trim() === "") {
      complain("Enter a word.");
      return;
    }
    await press(() => apiAddBlockedWord(word.trim()), {
      onDone: () => {
        setWord("");
        return "Word blocked.";
      },
      whyNot: notDone(OPEN_AGAIN),
      reload: onChanged
    });
  }

  const remove = (w: string): Promise<void> => press(() => apiRemoveBlockedWord(w), { onDone: () => "Word unblocked.", whyNot: notDone(OPEN_AGAIN), reload: onChanged });

  return (
    <div className="panel">
      <h2>Blocked words</h2>
      <p className="muted">Matches are replaced with **** in lobby chat (whole word, case-insensitive).</p>
      <div className="searchbar">
        <input
          value={word}
          onChange={(e) => setWord(e.target.value)}
          placeholder="word to block"
          onKeyDown={(e) => {
            if (e.key === "Enter") void add();
          }}
        />
        <button type="button" onClick={() => void add()} disabled={status === "busy"}>
          Block
        </button>
      </div>
      <Answered known={known}>
        {({ words }) =>
          words.length === 0 ? (
            <p className="muted">No blocked words.</p>
          ) : (
            <ul className="chips">
              {words.map((w) => (
                <li key={w} className="chip">
                  <code>{w}</code>
                  <button type="button" className="chipx" aria-label={`remove ${w}`} disabled={status === "busy"} onClick={() => void remove(w)}>
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )
        }
      </Answered>
      <StatusLine status={status} />
    </div>
  );
}

function AnnouncePanel() {
  const [text, setText] = useState("");
  const { status, press, complain } = usePress();

  async function send(): Promise<void> {
    if (text.trim() === "") {
      complain("Enter a message.");
      return;
    }
    await press(() => apiAnnounce(text.trim()), {
      onDone: () => {
        setText("");
        return "Announcement sent.";
      },
      whyNot: notDone("Open Audit to see.")
    });
  }

  return (
    <div className="panel">
      <h2>Announcement</h2>
      <p className="muted">Posts a message to the lobby chat as “Admin”.</p>
      <label>
        Message
        <input value={text} onChange={(e) => setText(e.target.value)} maxLength={500} />
      </label>
      <button type="button" onClick={() => void send()} disabled={status === "busy"}>
        Send announcement
      </button>
      <StatusLine status={status} />
    </div>
  );
}
