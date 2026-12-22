import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { getShops, saveDetails } from "./ledger";
import { claimLink } from "./roster";
import { direction, languages, say } from "./i18n";
import { Qr, cash, openShops, policy, sentence } from "./ui";

export const SHEET = 200;

/** The language on the printed cards, and of the page that they open. */
export function CardLanguage({ s, onChange }) {
  return (
    <label className="cardlanguage">
      Card language
      <select
        value={s.lang || "en"}
        onChange={async (e) =>
          onChange(await saveDetails(s, s.details, e.target.value))
        }
      >
        {Object.entries(languages).map(([code, name]) => (
          <option key={code} value={code}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}

function PrintCards({ s, from, list }) {
  const lang = s.lang || "en";
  const t = (text, values) => say(text, values, lang);
  const shops = openShops(s.allowed, list)
    .slice(0, 3)
    .map((m) => m.name)
    .join(", ");
  return (
    <div className="printout" lang={lang} dir={direction(lang)}>
      {s.households.slice(from, from + SHEET).map((h) => (
        <article key={h.index}>
          <div>
            <h2>
              <bdi>{h.name}</bdi>
            </h2>
            <p>{h.ref}</p>
            <strong>{cash(s.denomination / 1e7, s.asset, lang)}</strong>
            <p>
              {s.name}
              <br />
              {sentence(policy(s.allowed, lang), lang)}
            </p>
            <small>
              {h.seed ? (
                <>
                  {t("Scan with your phone camera to claim. It works once.")}
                  <br />
                  {t(
                    "No smartphone? Take this card to an approved shop. Staff can scan it for you.",
                  )}
                  {shops && (
                    <>
                      <br />
                      {t("Shops: {shops}", { shops })}
                    </>
                  )}
                  <br />
                  {t("Keep this card safe, like cash.")}
                </>
              ) : (
                <>
                  {t(
                    "Scan with the phone you enrolled with. It opens on no other phone.",
                  )}
                  <br />
                  {t("New phone? Enter your recovery code there first.")}
                </>
              )}
            </small>
          </div>
          <Qr
            text={claimLink({ ...s, ...h })}
            label={"QR code for " + h.name}
          />
        </article>
      ))}
    </div>
  );
}

/** Opens the print dialog with one sheet of cards. */
export function usePrinter(s) {
  const [printing, setPrinting] = useState(null);
  useEffect(() => {
    if (!printing) return;
    const after = () => setPrinting(null);
    window.addEventListener("afterprint", after);
    window.print();
    return () => window.removeEventListener("afterprint", after);
  }, [printing]);
  return {
    // The cards name the shops that are approved on the day they are printed.
    // A program that is not published yet starts with the vault's own list.
    print: (from = 0) =>
      getShops(s.program)
        .catch(() => undefined)
        .then((list) => setPrinting({ from, list })),
    // Outside the page, so that printing can hide everything else.
    printout:
      printing &&
      createPortal(<PrintCards s={s} {...printing} />, document.body),
  };
}
