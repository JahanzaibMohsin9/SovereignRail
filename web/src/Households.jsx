import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Download,
  EyeOff,
  FileUp,
  Info,
  LockKeyhole,
  Printer,
  ShieldCheck,
  Smartphone,
  TriangleAlert,
  Undo2,
  UsersRound,
  X,
} from "lucide-react";
import {
  COLUMNS,
  MAX_HOUSEHOLDS,
  SAMPLE,
  damagedId,
  findRepeats,
  parseRoster,
  toCsv,
} from "./roster";
import { enrollCodes, readEnrollCode } from "./packet";
import { ReadCode } from "./Scanner";
import { CopyButton, cash, plural, saveFile } from "./ui";

// How large a group a claim hides in. Below ten, guessing gets easy.
const crowds = [
  [50, "Strong"],
  [10, "Good"],
  [0, "Weak"],
];
function Crowd({ count }) {
  const at = crowds.findIndex(([from]) => count >= from);
  const level = crowds.length - at;
  return (
    <div className={"crowd level" + level}>
      <EyeOff size={18} />
      <div>
        <b>
          1 of {plural(count, "household")}{" "}
          <small>· names never leave this device</small>
        </b>
        <p>
          {level === 1
            ? "A small group is easier to guess. Ten or more households hide each claim better."
            : `When someone claims, the public can only tell it was one of these ${count.toLocaleString("en-US")}.`}
        </p>
      </div>
      <span className="meter">
        <span>
          {crowds.map((_, i) => (
            <i key={i} className={i < level ? "on" : ""} />
          ))}
        </span>
        {crowds[at][1]} privacy
      </span>
    </div>
  );
}

/** Add codes to a list. A code goes to the row it names, or to a new one. */
export function addCodes(list, text) {
  const next = [...list];
  let added = 0;
  for (const code of enrollCodes(text)) {
    const { commitment, label } = readEnrollCode(code);
    if (next.some((h) => h.commitment === commitment)) continue;
    const wanted = label.trim().toLowerCase();
    const at = next.findIndex(
      (h) =>
        wanted &&
        !h.commitment &&
        [h.ref, h.name].some((v) => v.toLowerCase() === wanted),
    );
    if (at >= 0) next[at] = { ...next[at], commitment };
    else {
      const name = label || "Self-enrolled " + (next.length + 1);
      next.push({ name, ref: "", id: "", phone: "", commitment });
      added++;
    }
  }
  return { next, added };
}
/** Households that made their own secret hand over a code, by QR or as text. */
function Codes({ list, onCodes }) {
  const [msg, setMsg] = useState("");
  function read(text) {
    try {
      if (!enrollCodes(text).length)
        throw Error("That is not an enrollment code.");
      const { next, added } = addCodes(list, text);
      const known = next.filter((h) => h.commitment).length;
      const before = list.filter((h) => h.commitment).length;
      setMsg(
        known === before
          ? "That code is already on the list."
          : `Added ${plural(known - before, "enrollment code")}.`,
      );
      onCodes(next, added);
      return true;
    } catch (e) {
      setMsg(e.message);
      return false;
    }
  }
  return (
    <div className="codes">
      <p className="note">
        Each household opens the enrollment page and shows you a code. Its
        secret never leaves its phone, so nobody here can follow or spend its
        voucher, or replace it if the phone is lost.
      </p>
      <CopyButton
        className="outline"
        text={location.origin + "/?enroll"}
        label="Copy enrollment page link"
        done="Link copied"
      />
      <ReadCode
        button="Scan an enrollment code"
        label="Or paste enrollment codes"
        onRead={read}
      />
      {msg && (
        <p className="note" role="status">
          {msg}
        </p>
      )}
    </div>
  );
}

/** Whether the agency prints this household's card or its phone holds the secret. */
export const SecretBadge = ({ own }) => (
  <em className={"secretbadge" + (own ? " own" : "")}>
    {own ? <Smartphone size={13} /> : <Printer size={13} />}
    {own ? "Own secret" : "Printed card"}
  </em>
);

function ImportList({ more, onLoad }) {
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
        <b>
          {more
            ? "Drop another CSV to add to this list"
            : "Drop a CSV or choose a file"}
        </b>
        <small>One household per row. Only the name is required.</small>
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
      <div className="columnsof">
        <div>
          <b>Expected columns</b>
          <button
            className="plain"
            onClick={() =>
              saveFile(
                "household-list-template.csv",
                toCsv([COLUMNS]),
                "text/csv",
              )
            }
          >
            <Download size={15} /> Download CSV template
          </button>
        </div>
        <code>{COLUMNS.join(", ")}</code>
      </div>
      {pasting ? (
        <div className="field">
          <textarea
            autoFocus
            rows={6}
            value={text}
            aria-label="Household list"
            placeholder={
              "Household, National ID, Phone\nOkafor family, ID-0001041, +00 555-0141"
            }
            onChange={(e) => setText(e.target.value)}
            onPaste={(e) => {
              // Browsers freeze while typing thousands of rows into a box.
              const pasted = e.clipboardData.getData("text/plain");
              if (pasted.length < 20000 || text) return;
              e.preventDefault();
              load(pasted);
            }}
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
  const first = useRef();
  // Loading a list can push the first question below the screen.
  useEffect(() => {
    first.current.scrollIntoView({ block: "nearest" });
  }, []);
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
            Remove all {certain.length} exact repeats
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
      {repeats.slice(0, 4).map((r, at) => (
        <article key={r.index} ref={at ? null : first}>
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
            {!r.same && (
              <button className="outline" onClick={() => onKeep([r.index])}>
                Keep both
              </button>
            )}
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
  const own = list.filter((h) => h.commitment).length;
  const printed = list.length - own;
  const [removed, setRemoved] = useState(null),
    // Which way of adding is open. A loaded list closes the import box.
    [adding, setAdding] = useState(list.length ? null : "cards");
  const open = list.length ? adding : adding || "cards";
  function remove(rows) {
    setRemoved(rows.toSorted((a, b) => a - b).map((i) => [i, list[i]]));
    setList(list.filter((_, i) => !rows.includes(i)));
  }
  function undo() {
    const next = [...list];
    for (const [i, h] of removed) next.splice(i, 0, h);
    setList(next);
    setRemoved(null);
  }
  const why = !list.length
    ? "Add households or scan an enrollment code to continue."
    : repeats.length
      ? `Resolve ${plural(repeats.length, "possible repeat")} above to continue.`
      : tooMany
        ? `Shorten the list to ${MAX_HOUSEHOLDS.toLocaleString("en-US")} households to continue.`
        : tooMuch
          ? "Lower the voucher amount to continue."
          : "";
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
            IDs and phone numbers only help find repeats, then they are
            discarded. No name or ID is ever uploaded.
          </p>
        </div>
      </div>
      <p className="note under" id="ways">
        Add households either way, or mix both in one list.
      </p>
      <div className="modes" role="group" aria-labelledby="ways">
        {[
          [
            "cards",
            Printer,
            "Printed cards",
            "Import a list. You make a card for each household to hold, like cash.",
            printed,
          ],
          [
            "codes",
            Smartphone,
            "Self-enrollment",
            "Scan a code from their phone. It makes a secret that even you never see.",
            own,
          ],
        ].map(([way, Icon, title, text, count]) => (
          <button
            key={way}
            aria-pressed={open === way}
            onClick={() => setAdding(open === way && list.length ? null : way)}
          >
            <Icon size={18} />
            <span>
              <b>
                {title}
                {count > 0 && <i>{count.toLocaleString("en-US")} added</i>}
              </b>
              <small>{text}</small>
            </span>
          </button>
        ))}
      </div>
      {open === "cards" && (
        <ImportList
          more={list.length > 0}
          onLoad={(found) => {
            setImported((n) => (list.length ? n : 0) + found.length);
            setList([...list, ...found]);
            setAdding(null);
          }}
        />
      )}
      {open === "codes" && (
        <Codes
          list={list}
          onCodes={(next, added) => {
            setImported((n) => (list.length ? n : 0) + added);
            setList(next);
          }}
        />
      )}
      {list.length > 0 && (
        <>
          <div className="between rosterhead">
            <b>
              {plural(list.length, "household")}
              {own > 0 && (
                <small>
                  {" "}
                  · {printed ? plural(printed, "printed card") + ", " : ""}
                  {own} with their own secret
                </small>
              )}
            </b>
            <button
              className="plain"
              onClick={() => {
                setList([]);
                setRemoved(null);
                setAdding("cards");
              }}
            >
              Clear list
            </button>
          </div>
          <Crowd count={list.length} />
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
              1.04E+11), so {damaged === 1 ? "it was" : "they were"} not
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
                <SecretBadge own={!!h.commitment} />
                <button
                  aria-label={"Remove " + h.name}
                  onClick={() => remove([i])}
                >
                  <X size={15} />
                </button>
              </div>
            ))}
          </div>
          {tooMany && (
            <p role="alert">
              A program holds up to {MAX_HOUSEHOLDS.toLocaleString("en-US")}{" "}
              households. Split this list into several programs.
            </p>
          )}
          {!tooMany && tooMuch && (
            <p role="alert">
              This list needs {cash(sum, asset)}. This demo can fund up to{" "}
              {cash(limit, asset)}.
            </p>
          )}
        </>
      )}
      <div className="pager">
        {removed && (
          <p className="undo" role="status">
            {removed.length === 1
              ? `Removed ${removed[0][1].name}.`
              : `Removed ${removed.length} rows.`}
            <button className="plain" onClick={undo}>
              <Undo2 size={15} /> Undo
            </button>
          </p>
        )}
        {why && (
          <p className="why" role="status">
            <Info size={16} /> {why}
          </p>
        )}
        <button className="outline" onClick={onBack}>
          <ArrowLeft size={17} /> Back
        </button>
        <button className="primary" disabled={!!why} onClick={onNext}>
          Review <ArrowRight size={18} />
        </button>
      </div>
    </>
  );
}
