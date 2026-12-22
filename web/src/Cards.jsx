import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  Bus,
  CalendarClock,
  GraduationCap,
  HeartPulse,
  House,
  Monitor,
  Package,
  Pill,
  Utensils,
} from "lucide-react";
import { done, getProgram, getShops, saveLanguages } from "./ledger";
import { claimLink } from "./roster";
import { direction, languages, say } from "./i18n";
import { Qr, cash, day, openShops, policy, sentence } from "./ui";

export const SHEET = 200;
const PAGE = 4;
// In the order of the vault's category bits.
const icons = [
  Utensils,
  Pill,
  House,
  GraduationCap,
  Monitor,
  Bus,
  HeartPulse,
  Package,
];
const options = Object.entries(languages);

/** The language on the printed cards, and of the page that they open. */
export function CardLanguage({ s, onChange }) {
  const lang = s.lang || "en";
  const pick = async (first, second) =>
    onChange(await saveLanguages(s, first, second));
  return (
    <span className="cardlanguages">
      <label className="cardlanguage">
        Card language
        <select value={lang} onChange={(e) => pick(e.target.value, s.also)}>
          {options.map(([code, name]) => (
            <option key={code} value={code}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <label className="cardlanguage">
        Second language
        <select
          value={s.also || ""}
          onChange={(e) => pick(lang, e.target.value)}
        >
          <option value="">None</option>
          {options
            .filter(([code]) => code !== lang)
            .map(([code, name]) => (
              <option key={code} value={code}>
                {name}
              </option>
            ))}
        </select>
      </label>
    </span>
  );
}

/** What the voucher buys, until when, and how to use it, in one language. */
function Wording({ s, own, expires, lang }) {
  const t = (text, values) => say(text, values, lang);
  return (
    <div lang={lang} dir={direction(lang)}>
      <b>{sentence(policy(s.allowed, lang), lang)}</b>
      {expires && (
        <p className="until">
          <CalendarClock /> {t("Claim by {date}", { date: day(expires, lang) })}
        </p>
      )}
      {own ? (
        <>
          <p>
            {t(
              "Scan with the phone you enrolled with. It opens on no other phone.",
            )}
          </p>
          <p>{t("New phone? Enter your recovery code there first.")}</p>
        </>
      ) : (
        <>
          <p>{t("Scan with your phone camera to claim. It works once.")}</p>
          <p>
            {t(
              "No smartphone? Take this card to an approved shop. Staff can scan it for you.",
            )}
          </p>
          <p>{t("Keep this card safe, like cash.")}</p>
        </>
      )}
    </div>
  );
}

function PrintCards({ s, from, list, expires }) {
  const lang = s.lang || "en";
  const spoken = [lang, s.also].filter(Boolean);
  const shops = openShops(s.allowed, list)
    .slice(0, 3)
    .map((m) => m.name)
    .join(", ");
  const cards = s.households.slice(from, from + SHEET);
  const pages = Array.from({ length: Math.ceil(cards.length / PAGE) }, (_, i) =>
    cards.slice(i * PAGE, (i + 1) * PAGE),
  );
  return (
    <div className="printout" lang={lang} dir={direction(lang)}>
      {pages.map((page) => (
        <section key={page[0].index}>
          {page.map((h) => (
            <article key={h.index}>
              <header>
                <h2>
                  <bdi>{h.name}</bdi>
                </h2>
                <bdi>{h.ref}</bdi>
                <strong>{cash(s.denomination / 1e7, s.asset, lang)}</strong>
              </header>
              <Qr
                text={claimLink({ ...s, ...h })}
                label={"QR code for " + h.name}
              />
              <div className="covers">
                <bdi>{s.name}</bdi>
                <span aria-hidden="true">
                  {icons.map(
                    (Icon, i) => !!(s.allowed & (1 << i)) && <Icon key={i} />,
                  )}
                </span>
              </div>
              {h.seed && shops && (
                <p className="where">
                  {say("Shops: {shops}", { shops }, lang)}
                </p>
              )}
              <div className={spoken.length > 1 ? "wording two" : "wording"}>
                {spoken.map((lang) => (
                  <Wording key={lang} {...{ s, expires, lang }} own={!h.seed} />
                ))}
              </div>
            </article>
          ))}
        </section>
      ))}
    </div>
  );
}

/** Opens the print dialog with one sheet of cards. */
export function usePrinter(s) {
  const [printing, setPrinting] = useState(null),
    [preparing, setPreparing] = useState(false);
  useEffect(() => {
    if (!printing) return;
    const after = () => setPrinting(null);
    window.addEventListener("afterprint", after);
    window.print();
    return () => window.removeEventListener("afterprint", after);
  }, [printing]);
  return {
    // The cards name the shops that are approved on the day they are printed.
    // A program that is not published yet starts with the vault's own list, and
    // its claim period has not begun, so those cards carry no date.
    print: async (from = 0) => {
      if (!done(s, "Program")) return setPrinting({ from });
      setPreparing(true);
      const [list, expires] = await Promise.all([
        getShops(s.program).catch(() => undefined),
        getProgram(s.program)
          .then(({ p }) => Number(p.expires_at))
          .catch(() => undefined),
      ]);
      setPreparing(false);
      setPrinting({ from, list, expires });
    },
    preparing,
    // Outside the page, so that printing can hide everything else.
    printout:
      printing &&
      createPortal(<PrintCards s={s} {...printing} />, document.body),
  };
}
