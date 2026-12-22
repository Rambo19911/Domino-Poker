"use client";

import { useState } from "react";

import type { AppStrings } from "../../lib/i18n";
import { TextField } from "../ui/TextField";

/** A password, with an eye that shows what is typed. */
export function PasswordField({
  labels: t,
  label,
  autoComplete,
  value,
  onChange,
  hint
}: {
  readonly labels: AppStrings;
  readonly label: string;
  readonly autoComplete: "current-password" | "new-password";
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly hint?: string | undefined;
}) {
  const [shown, setShown] = useState(false);
  return (
    <TextField
      label={label}
      type={shown ? "text" : "password"}
      autoComplete={autoComplete}
      autoCapitalize="none"
      spellCheck={false}
      value={value}
      maxLength={200}
      onChange={(event) => onChange(event.currentTarget.value)}
      required
      hint={hint}
      trailing={
        <button className="uiFieldEye" type="button" aria-label={shown ? t.hidePassword : t.showPassword} aria-pressed={shown} onClick={() => setShown(!shown)}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
            <circle cx="12" cy="12" r="3" />
            {shown ? <path d="M4 4l16 16" /> : null}
          </svg>
        </button>
      }
    />
  );
}
