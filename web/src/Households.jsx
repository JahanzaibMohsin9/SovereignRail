import React, { useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  EyeOff,
  FileUp,
  LockKeyhole,
  ShieldCheck,
  TriangleAlert,
  UsersRound,
  X,
} from "lucide-react";
import {
  MAX_HOUSEHOLDS,
  SAMPLE,
  damagedId,
  findRepeats,
  parseRoster,
} from "./roster";
import { show } from "./ui";

// Below this, an outsider could narrow a claim down by guessing.
const SMALL_GROUP = 10;
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

function ImportList({ onLoad }) {
  const [over, setOver] = useState(false),
    [pasting, setPasting] = useState(false),
    [text, setText] = useState(""),
    [error, setError] = useState("");
  const input = useRef();
  function load(content) {
    const found = parseRoster(content);
    if (!found.length) return setError("No households found in that list.");
    onLoad(found);
  }
  async function read(file) {
    if (!file) return;
    if (file.size > 1e6) return setError("Choose a CSV file under 1 MB.");
    const content = await file.text();
    if (content.includes("\0"))
      return setError("That is not a text file. Export the sheet as CSV.");
    load(content);
  }
  return (
    <>
      <button
        className={"drop" + (over ? " over" : "")}
        onClick={() => input.current.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          read(e.dataTransfer.files[0]);
        }}
      >
        <FileUp size={26} />
        <b>Drop a CSV or choose a file</b>
        <small>
          One household per row · CNIC, phone and reference optional
        </small>
      </button>
      <input
        ref={input}
        type="file"
        accept=".csv,.tsv,.txt,text/csv,text/plain"
        hidden
        aria-label="Household list file"
        onChange={(e) => {
          read(e.target.files[0]);
          e.target.value = "";
        }}
      />
      {pasting ? (
        <div className="field">
          <textarea
            autoFocus
            rows={6}
            value={text}
            aria-label="Household list"
            placeholder={"Name, CNIC, Phone\nOkafor family, 00000-0001041-1"}
            onChange={(e) => setText(e.target.value)}
          />
          <button className="outline" onClick={() => load(text)}>
            Import pasted list
          </button>
        </div>
      ) : (
        <div className="between quick">
          <button className="outline" onClick={() => load(SAMPLE)}>
            Use a sample list
          </button>
          <button className="plain" onClick={() => setPasting(true)}>
            Paste from a spreadsheet
          </button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </>
  );
}

function Repeats({ list, repeats, onRemove, onKeep }) {
  const certain = repeats.filter((r) => r.certain);
  const hints = repeats.filter((r) => !r.certain);
  return (
    <section className="repeats" role="alert">
      <div className="between">
        <b>
          <TriangleAlert size={17} />
          {plural(repeats.length, "possible repeat")} to review
        </b>
        {certain.length > 1 && (
          <button
            className="plain"
            onClick={() => onRemove(certain.map((r) => r.index))}
          >
            Remove all {certain.length} with the same ID
          </button>
        )}
        {hints.length > 1 && (
          <button
            className="plain"
            onClick={() => onKeep(hints.map((r) => r.index))}
          >
            Keep all {hints.length} others
          </button>
        )}
      </div>
      {repeats.slice(0, 4).map((r) => (
        <article key={r.index}>
          <span className={"reason" + (r.certain ? " certain" : "")}>
            {r.reasons.join(" · ")}
          </span>
          {[r.other, r.index].map((i) => (
            <div key={i}>
              <small>Row {i + 1}</small>
              <b>{list[i].name}</b>
              <span>
                {[list[i].id, list[i].phone, list[i].ref]
                  .filter(Boolean)
                  .map((v, n) => (
                    <React.Fragment key={n}>
                      {n > 0 && " · "}
                      <i>{v}</i>
                    </React.Fragment>
                  ))}
              </span>
            </div>
          ))}
          <div className="decide">
            <button className="outline" onClick={() => onRemove([r.index])}>
              Remove row {r.index + 1}
            </button>
            <button className="outline" onClick={() => onKeep([r.index])}>
              Keep both
            </button>
          </div>
        </article>
      ))}
      {repeats.length > 4 && (
        <p className="note">{repeats.length - 4} more after these.</p>
      )}
    </section>
  );
}

export default function Households({
  list,
  setList,
  setImported,
  sum,
  asset,
  limit,
  onBack,
  onNext,
}) {
  const repeats = useMemo(() => findRepeats(list), [list]);
  const flagged = new Set(repeats.map((r) => r.index));
  const damaged = list.filter((h) => damagedId(h.id)).length;
  const kept = list.filter((h) => h.reviewed).length;
  const tooMany = list.length > MAX_HOUSEHOLDS;
  const tooMuch = sum > limit;
  const remove = (rows) => setList(list.filter((_, i) => !rows.includes(i)));
  const keep = (rows) =>
    setList(
      list.map((h, i) => (rows.includes(i) ? { ...h, reviewed: true } : h)),
    );
  return (
    <>
      <div className="eyebrow">
        <UsersRound size={16} /> 02 / HOUSEHOLDS
      </div>
      <h1>Who is eligible?</h1>
      <div className="info">
        <LockKeyhole />
        <div>
          <b>This list stays in your browser</b>
          <p>
            CNICs and phone numbers are only used to find repeats, then
            discarded when you publish. The ledger receives one fingerprint of
            the whole list.
          </p>
        </div>
      </div>
      {!list.length ? (
        <ImportList
          onLoad={(found) => {
            setImported(found.length);
            setList(found);
          }}
        />
      ) : (
        <>
          <div className="between rosterhead">
            <b>{plural(list.length, "household")}</b>
            <button className="plain" onClick={() => setList([])}>
              Replace list
            </button>
          </div>
          {repeats.length ? (
            <Repeats
              list={list}
              repeats={repeats}
              onRemove={remove}
              onKeep={keep}
            />
          ) : (
            <p className="note hint clear">
              <ShieldCheck size={16} />
              {kept
                ? `No repeats left. You kept ${plural(kept, "row")} after review.`
                : "No repeats found."}
            </p>
          )}
          {damaged > 0 && (
            <p role="alert">
              Excel shortened {plural(damaged, "ID number")} (for example
              3.52E+12), so {damaged === 1 ? "it was" : "they were"} not
              checked. Format that column as text and export again.
            </p>
          )}
          <div
            className="roster"
            tabIndex={0}
            role="region"
            aria-label="Imported households"
          >
            {list.map((h, i) => (
              <div key={i} className={flagged.has(i) ? "repeat" : ""}>
                <small>{i + 1}</small>
                <b>{h.name}</b>
                <span>{h.id || h.ref || h.phone}</span>
                <button
                  aria-label={"Remove " + h.name}
                  onClick={() => remove([i])}
                >
                  <X size={15} />
                </button>
              </div>
            ))}
          </div>
          {list.length < SMALL_GROUP && (
            <p className="note hint">
              <EyeOff size={16} /> Small groups are easier to guess. With{" "}
              {SMALL_GROUP} or more households, each claim blends in better.
            </p>
          )}
          {tooMany && (
            <p role="alert">
              A program holds up to {MAX_HOUSEHOLDS} households. Split this list
              into several programs.
            </p>
          )}
          {!tooMany && tooMuch && (
            <p role="alert">
              This pool needs {show(sum)} {asset}. This Testnet demo can fund up
              to {show(limit)} {asset}. Lower the voucher amount.
            </p>
          )}
        </>
      )}
      <div className="pager">
        <button className="outline" onClick={onBack}>
          <ArrowLeft size={17} /> Rules
        </button>
        <button
          className="primary"
          disabled={!list.length || !!repeats.length || tooMany || tooMuch}
          onClick={onNext}
        >
          Review <ArrowRight size={18} />
        </button>
      </div>
    </>
  );
}
