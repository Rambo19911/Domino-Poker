"use client";

import { useRef, useState } from "react";

import { apiContact } from "../lib/contact/contactApi";
import { sendLetter } from "../lib/effects/sendLetter";
import { emailLocale, type AppStrings, type Locale } from "../lib/i18n";
import { LOGO_SRC, PRIVACY_URL } from "../lib/site";
import { useCrumple } from "./useCrumple";

/** Klienta validācija (atspoguļo serveri): e-pasta formāts + ziņas garums 10..2000. */
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/u;
const MESSAGE_MIN = 10;
const MESSAGE_MAX = 2000;

type ContactStatus = "idle" | "sending" | "sent" | "error";

/**
 * Kontaktforma (About panelī): e-pasts + ziņojums → `POST /contact`. Anonīms drīkst;
 * serveris ir autoritāte (validē + rate-limito + sūta). Šeit tikai forma + statuss
 * abās spēles valodās. Pēc veiksmes lauki tiek notīrīti un parādās paldies-ziņa.
 * Forma ir vēstules lapa: nosūtīta tā aizlido, atmesta to saburza un iemet grozā.
 */
export function ContactForm({
  labels: t,
  locale
}: {
  readonly labels: AppStrings;
  readonly locale: Locale;
}) {
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [status, setStatus] = useState<ContactStatus>("idle");
  // Kļūdas teksts no pēdējā mēģinājuma (validācija/rate-limit/piegāde); tukšs = nav.
  const [errorText, setErrorText] = useState("");

  const letter = useRef<HTMLDivElement>(null);
  const bin = useRef<HTMLButtonElement>(null);
  const empty = email === "" && message === "";
  const clear = (): void => {
    setEmail("");
    setMessage("");
  };
  const crumple = useCrumple({
    letter,
    bin,
    onDiscard: () => {
      clear();
      setStatus("idle");
    }
  });

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (status === "sending") return;

    const trimmedEmail = email.trim();
    const trimmedMessage = message.trim();
    if (!EMAIL_RE.test(trimmedEmail) || trimmedMessage.length < MESSAGE_MIN) {
      setStatus("error");
      setErrorText(t.contactValidation);
      return;
    }

    setStatus("sending");
    setErrorText("");
    const result = await apiContact(trimmedEmail, trimmedMessage, emailLocale(locale));
    if (result.ok) {
      if (letter.current !== null) sendLetter(letter.current);
      setStatus("sent");
      clear();
      return;
    }
    setStatus("error");
    setErrorText(result.status === 429 ? t.contactRateLimited : t.contactError);
  };

  const isSending = status === "sending";

  return (
    <form className="contactForm" onSubmit={submit}>
      <h3 className="contactTitle">{t.contactTitle}</h3>
      <p className="contactIntro">{t.contactIntro}</p>

      <div className="contactLetter" ref={letter} data-state={crumple.state}>
        <img className="contactStamp" src={LOGO_SRC} alt="" width={44} height={44} draggable={false} />
        <label className="contactField">
          <span>{t.contactEmailLabel}</span>
          <input
            type="email"
            inputMode="email"
            autoComplete="email"
            required
            maxLength={254}
            value={email}
            placeholder={t.contactEmailPlaceholder}
            onChange={(event) => setEmail(event.currentTarget.value)}
          />
        </label>

        <label className="contactField">
          <span>{t.contactMessageLabel}</span>
          <textarea
            required
            rows={5}
            maxLength={MESSAGE_MAX}
            value={message}
            placeholder={t.contactMessagePlaceholder}
            onChange={(event) => setMessage(event.currentTarget.value)}
          />
        </label>
      </div>

      <div className="contactActions">
        {status === "sent" ? (
          <p className="contactStatus contactStatusOk" role="status">{t.contactSuccess}</p>
        ) : null}
        {status === "error" ? (
          <p className="contactStatus contactStatusError" role="alert">{errorText}</p>
        ) : null}
        <button
          className="textButton contactDiscard"
          type="button"
          ref={bin}
          data-state={crumple.state}
          disabled={isSending || empty}
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            crumple.press();
          }}
          onPointerUp={crumple.release}
          onPointerCancel={crumple.release}
          onClick={crumple.discard}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <ellipse cx="12" cy="6.5" rx="8" ry="2.4" />
            <path d="M4 6.5 6 20c0 .8 2.7 1.5 6 1.5s6-.7 6-1.5l2-13.5M9 8.8l.8 12.4M15 8.8l-.8 12.4M5 13.4c1.5.8 4 1.3 7 1.3s5.5-.5 7-1.3" />
          </svg>
          {t.contactDiscard}
        </button>
        <button className="primaryButton contactSend" type="submit" disabled={isSending}>
          {isSending ? t.contactSending : t.contactSend}
        </button>
      </div>

      <p className="contactIntro">
        <a className="shopLink" href={PRIVACY_URL} target="_blank" rel="noopener">
          {t.privacy}
        </a>
      </p>
    </form>
  );
}
