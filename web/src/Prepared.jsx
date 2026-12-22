import React, { useState } from "react";
import {
  ArchiveRestore,
  ArrowRight,
  Check,
  CloudUpload,
  Info,
  Printer,
  Save,
} from "lucide-react";
import { BackupDialog } from "./Backup";
import { CardLanguage, usePrinter } from "./Cards";
import { Notice, Stages, cash, createStages, plural, useOnline } from "./ui";

/** Cards made without a connection. They work once the program is funded. */
export default function Prepared({
  s,
  onChange,
  busy,
  msg,
  onPublish,
  onReset,
}) {
  const online = useOnline();
  const [saving, setSaving] = useState(false),
    [saved, setSaved] = useState(false);
  const { print, printout } = usePrinter(s);
  const sum = cash((s.denomination * s.households.length) / 1e7, s.asset);
  if (busy)
    return (
      <>
        <h1>Creating vouchers.</h1>
        <Stages list={createStages(s.asset)} busy={busy} />
        <div className="pager">
          <button className="primary" disabled>
            Keep this tab open
          </button>
        </div>
      </>
    );
  return (
    <>
      <div className="eyebrow">
        <Check size={16} /> PREPARED ON THIS DEVICE
      </div>
      <h1>{plural(s.households.length, "card")} ready to print.</h1>
      <p>
        Nothing is on Stellar yet. The cards start working as soon as you fund
        the program with {sum}, which needs a connection.
      </p>
      <ol className="todo">
        <li>
          <Save size={18} />
          <span>
            <b>Save a backup</b>
            <small>Until you publish, this browser has the only copy.</small>
          </span>
          <button className="outline" onClick={() => setSaving(true)}>
            {saved ? "Backup saved" : "Save backup"}
          </button>
        </li>
        <li>
          <Printer size={18} />
          <span>
            <b>Print the cards</b>
            <small>
              <CardLanguage s={s} onChange={onChange} />
            </small>
          </span>
          <button className="outline" onClick={() => print()}>
            Print cards
          </button>
        </li>
        <li>
          <CloudUpload size={18} />
          <span>
            <b>Fund and publish</b>
            <small>
              {online
                ? "You are online, so you can do this now."
                : "Come back to this page once you are online."}
            </small>
          </span>
        </li>
      </ol>
      <div className="info">
        <Info />
        <div>
          <b>Tell households when to scan</b>
          <p>A card scanned before then says the program has not started.</p>
        </div>
      </div>
      <Notice msg={msg} />
      <div className="pager">
        <button className="primary" disabled={!online} onClick={onPublish}>
          {online ? "Fund & create vouchers" : "Connect to publish"}
          <ArrowRight size={18} />
        </button>
      </div>
      <button className="plain restart" onClick={onReset}>
        <ArchiveRestore size={15} /> Discard these cards and start again
      </button>
      {printout}
      {saving && (
        <BackupDialog
          s={s}
          onClose={() => setSaving(false)}
          onSaved={() => {
            setSaving(false);
            setSaved(true);
          }}
        />
      )}
    </>
  );
}
