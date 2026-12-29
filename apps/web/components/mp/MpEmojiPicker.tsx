"use client";

import { FREE_REACTIONS } from "@domino-poker/shared";
import { useEffect, useId, useRef, useState, type RefObject } from "react";

/** Those one can react with at a table, and more. */
const CHAT_EMOJIS = [
  ...FREE_REACTIONS,
  "😢", "😭", "😡", "😴", "🤯", "🫡",
  "👍", "👎", "👏", "🙌", "🤝", "🙏",
  "🔥", "✨", "💪", "❤️", "🎲", "🏆"
] as const;

export function MpEmojiPicker({
  inputRef,
  value,
  maxLength,
  label,
  insertLabel,
  onChange
}: {
  readonly inputRef: RefObject<HTMLInputElement | null>;
  readonly value: string;
  readonly maxLength: number;
  readonly label: string;
  readonly insertLabel: string;
  readonly onChange: (value: string) => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const panelId = useId();

  useClosing(isOpen, wrapperRef, inputRef, setIsOpen);

  const insertEmoji = (emoji: string) => {
    const input = inputRef.current;
    const [start, end] = selectionOf(input, value);
    const availableLength = maxLength - (value.length - (end - start));
    if (emoji.length > availableLength) {
      setIsOpen(false);
      input?.focus();
      return;
    }

    const nextValue = `${value.slice(0, start)}${emoji}${value.slice(end)}`;
    const nextCursor = Math.min(start + emoji.length, nextValue.length);

    onChange(nextValue);
    setIsOpen(false);
    window.requestAnimationFrame(() => {
      input?.focus();
      input?.setSelectionRange(nextCursor, nextCursor);
    });
  };

  return (
    <div className="mpEmojiPicker" ref={wrapperRef}>
      <button
        className="mpEmojiToggle"
        type="button"
        aria-label={label}
        aria-expanded={isOpen}
        aria-controls={isOpen ? panelId : undefined}
        onClick={() => setIsOpen((open) => !open)}
      >
        <EmojiIcon />
      </button>
      {isOpen ? (
        <div className="mpEmojiPanel glass" id={panelId} role="listbox" aria-label={label}>
          {CHAT_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              className="mpEmojiOption"
              type="button"
              role="option"
              aria-label={insertLabel.replace("{emoji}", emoji)}
              onClick={() => insertEmoji(emoji)}
            >
              {emoji}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** What is chosen in the field, or its end. */
const selectionOf = (input: HTMLInputElement | null, value: string): readonly [start: number, end: number] => [input?.selectionStart ?? value.length, input?.selectionEnd ?? value.length];

/** A press beside the panel closes it, and so does Escape, which goes back to the field. */
function useClosing(isOpen: boolean, wrapperRef: RefObject<HTMLElement | null>, inputRef: RefObject<HTMLInputElement | null>, setIsOpen: (isOpen: boolean) => void): void {
  useEffect(() => {
    if (!isOpen) return;

    const closeOnOutsidePress = (event: PointerEvent) => {
      if (!wrapperRef.current?.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // The panel alone: what it lies over hears the keys on the document, and would close too.
      event.preventDefault();
      event.stopPropagation();
      setIsOpen(false);
      inputRef.current?.focus();
    };

    document.addEventListener("pointerdown", closeOnOutsidePress);
    window.addEventListener("keydown", closeOnEscape, true);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePress);
      window.removeEventListener("keydown", closeOnEscape, true);
    };
  }, [isOpen, wrapperRef, inputRef, setIsOpen]);
}

function EmojiIcon() {
  return (
    <svg className="iconSvg" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="8.5" />
      <path d="M8.5 10h.01" />
      <path d="M15.5 10h.01" />
      <path d="M8.8 14.2a4.4 4.4 0 0 0 6.4 0" />
    </svg>
  );
}
