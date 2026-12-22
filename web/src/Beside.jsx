import React, { useEffect, useState } from "react";
import { FileText, Smartphone, Store, X } from "lucide-react";
import { claimLink } from "./roster";

const views = {
  household: ["Household phone", Smartphone],
  shop: ["Shop scanner", Store],
  report: ["Donor report", FileText],
};
const hints = {
  household:
    "Claim the voucher, try the airline to see a refusal, then pay the grocer.",
  shop: "Take a payment from this household’s printed card.",
  report: "What a donor sees. It updates after each claim and payment.",
};

/**
 * The real household, shop and donor pages beside the console. Each one is the
 * same page a phone would open, so nothing here is simulated.
 */
export default function Beside({ s, card, view, onView, onClose }) {
  const [opened, setOpened] = useState([]);
  useEffect(() => {
    setOpened((now) => (now.includes(view) ? now : [...now, view]));
  }, [view]);
  const hash = card ? new URL(claimLink({ ...s, ...card })).hash : "";
  const src = {
    household: "/?claim" + hash,
    shop: "/?assist" + hash,
    report: "/?report=" + s.program,
  };
  return (
    <aside className="beside" aria-label="Live view">
      <div className="between">
        <div className="viewtabs" role="group" aria-label="Whose screen">
          {Object.entries(views).map(([key, [label, Icon]]) => (
            <button
              key={key}
              aria-pressed={view === key}
              disabled={key !== "report" && !card}
              onClick={() => onView(key)}
            >
              <Icon size={15} /> {label}
            </button>
          ))}
        </div>
        <button
          className="close"
          aria-label="Close live view"
          onClick={onClose}
        >
          <X size={18} />
        </button>
      </div>
      <p className="note">
        {card && view !== "report" && <b>{card.name}. </b>}
        {hints[view]}
      </p>
      <div className="phone">
        {opened.map((key) => (
          <iframe
            key={key + (key === "report" ? "" : card?.index)}
            title={views[key][0]}
            src={src[key]}
            hidden={view !== key}
            allow="camera; clipboard-write; publickey-credentials-get; publickey-credentials-create"
          />
        ))}
      </div>
    </aside>
  );
}
