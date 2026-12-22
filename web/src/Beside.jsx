import React, { useEffect, useState } from "react";
import { FileText, QrCode, Smartphone, Store, X } from "lucide-react";
import { claimLink } from "./roster";

const views = {
  household: ["Household phone", "Household", Smartphone],
  till: ["Shop till", "Till", Store],
  shop: ["Shop scanner", "Scanner", QrCode],
  report: ["Donor report", "Report", FileText],
};
const hints = {
  household:
    "Claim the voucher, try the airline to see a refusal, then pay the grocer.",
  till: "Charge a bill, then type its code in the household’s voucher.",
  shop: "Take a payment from this household’s printed card.",
  report: "What a donor sees. It updates after each claim and payment.",
};

/**
 * The real household, shop and donor pages beside the console. Each one is the
 * same page a phone would open, so nothing here is simulated.
 */
export default function Beside({ s, card, shop, view, onView, onClose }) {
  const [opened, setOpened] = useState([]);
  useEffect(() => {
    setOpened((now) => (now.includes(view) ? now : [...now, view]));
  }, [view]);
  const hash = card ? new URL(claimLink({ ...s, ...card })).hash : "";
  const src = {
    household: "/?claim" + hash,
    till: "/?merchant=" + [s.program, shop].filter(Boolean).join("-"),
    shop: "/?assist" + hash,
    report: "/?report=" + s.program,
  };
  return (
    <aside className="beside" aria-label="Live view">
      <div className="between">
        <div className="viewtabs" role="group" aria-label="Whose screen">
          {Object.entries(views).map(([key, [label, name, Icon]]) => (
            <button
              key={key}
              aria-label={label}
              aria-pressed={view === key}
              disabled={["household", "shop"].includes(key) && !card}
              onClick={() => onView(key)}
            >
              <Icon size={15} /> {name}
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
        {card && ["household", "shop"].includes(view) && <b>{card.name}. </b>}
        {hints[view]}
      </p>
      <div className="phone">
        {opened.map((key) => (
          <iframe
            key={
              key +
              (key === "report" ? "" : key === "till" ? shop : card?.index)
            }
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
