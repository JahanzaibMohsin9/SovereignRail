import React, { useEffect, useState } from "react";
import { ArrowRight, KeyRound, LockKeyhole, Smartphone } from "lucide-react";
import { enrollSelf, enrollments, recover, recoveryCode } from "./enrollment";
import { enrollCode } from "./packet";
import { readClaim } from "./roster";
import { ReadCode } from "./Scanner";
import { phrase, say } from "./i18n";
import { CopyButton, Explain, Notice, Qr } from "./ui";

function Start({ onDone }) {
  const [label, setLabel] = useState(""),
    [restoring, setRestoring] = useState(false),
    [code, setCode] = useState(""),
    [busy, setBusy] = useState(""),
    [msg, setMsg] = useState(null);
  async function create(e) {
    e.preventDefault();
    setMsg(null);
    setBusy(phrase("Making a secret on this phone"));
    try {
      onDone(
        await (restoring
          ? recover(code, label.trim())
          : enrollSelf(label.trim())),
      );
    } catch (e) {
      setMsg({ kind: "error", text: say(e.message) });
      setBusy("");
    }
  }
  return (
    <section className="panel">
      <div className="eyebrow">
        <Smartphone size={16} /> {say("SELF-ENROLLMENT")}
      </div>
      <h1>{say("Enroll with your own phone.")}</h1>
      <p>
        {say(
          "This phone makes a secret that never leaves it. The agency gets a code that lets it add you to the list, but not follow or spend your voucher.",
        )}
      </p>
      <form onSubmit={create}>
        {restoring && (
          <label className="field">
            <span>{say("Recovery code")}</span>
            <input
              value={code}
              dir="ltr"
              autoComplete="off"
              onChange={(e) => setCode(e.target.value)}
            />
          </label>
        )}
        <label className="field">
          <span>
            {say("Your name or reference")} <small>{say("Optional")}</small>
          </span>
          <input
            value={label}
            maxLength={60}
            onChange={(e) => setLabel(e.target.value)}
          />
        </label>
        {!restoring && (
          <div className="info">
            <KeyRound />
            <div>
              <b>{say("Save the recovery code on the next screen")}</b>
              <p>
                {say(
                  "If you lose this phone, that code is the only way back to your voucher.",
                )}
              </p>
            </div>
          </div>
        )}
        <button
          className="primary wide"
          disabled={!!busy || (restoring && !code)}
        >
          {restoring
            ? say("Restore my secret")
            : say("Create my enrollment code")}
          <ArrowRight size={18} />
        </button>
      </form>
      <Notice busy={busy} msg={msg} />
      <button
        className="plain restart"
        onClick={() => setRestoring(!restoring)}
      >
        {restoring
          ? say("I have no recovery code")
          : say("I have a recovery code")}
      </button>
    </section>
  );
}

export default function Enroll() {
  const [all, setAll] = useState(null),
    [adding, setAdding] = useState(false),
    [shown, setShown] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    enrollments().then(setAll);
  }, []);
  if (!all) return null;
  const mine = all.at(-1);
  if (!mine || adding)
    return (
      <div className="household">
        <Start
          onDone={async () => {
            setAll(await enrollments());
            setAdding(false);
          }}
        />
      </div>
    );
  const code = enrollCode(mine);
  function open(value) {
    try {
      readClaim(value.slice(value.indexOf("#")));
      location.assign("/?claim" + value.slice(value.indexOf("#")));
      return true;
    } catch {
      setError(
        say("That is not a voucher link. Ask the agency to show it again."),
      );
      return false;
    }
  }
  return (
    <div className="household">
      <section className="panel asking">
        <h1>{say("Show this to the agency.")}</h1>
        <p>{mine.label || say("Your enrollment code")}</p>
        <Qr text={code} label={say("QR code of your enrollment code")} />
        <CopyButton
          className="primary wide"
          text={code}
          label={say("Copy enrollment code")}
          done={say("Code copied")}
        />
        <p className="note under">
          {say(
            "It is safe to share. Nobody can work back from it to your secret.",
          )}
        </p>
      </section>
      <section className="panel context keepcode">
        <h3>
          <KeyRound size={18} />{" "}
          {say("Before you leave: save your recovery code")}
        </h3>
        <p className="note">
          {say(
            "If you lose this phone, nobody else can bring your voucher back, not even the agency. Write the code down and keep it private.",
          )}
        </p>
        {shown && (
          <code className="recovery" dir="ltr">
            {recoveryCode(mine)}
          </code>
        )}
        <div className="actions">
          <button className="outline" onClick={() => setShown(!shown)}>
            {shown ? say("Hide recovery code") : say("Show recovery code")}
          </button>
        </div>
      </section>
      <section className="panel context">
        <h3>
          <ArrowRight size={18} /> {say("Then open your voucher")}
        </h3>
        <p className="note">
          {say(
            "Once the program starts, the agency gives you a link or a QR code. It works only on this phone.",
          )}
        </p>
        <ReadCode
          button={say("Scan the agency’s code")}
          label={say("Or paste the link")}
          onRead={open}
        />
        {error && <p role="alert">{error}</p>}
        <Explain title={say("How does this stay private?")}>
          <p>
            <LockKeyhole size={13} />{" "}
            {say(
              "Your phone sends a one-way commitment. To claim, it proves it knows the secret behind one commitment on the list, without saying which. The code a claim leaves on the ledger comes from that secret, so the agency cannot work it out.",
            )}
          </p>
          <p>
            {say(
              "For developers: the commitment is Poseidon(secret, salt), a leaf of the program’s Merkle tree. The agency returns only the index and sibling hashes.",
            )}
          </p>
        </Explain>
        <button className="plain restart" onClick={() => setAdding(true)}>
          {say("Enroll another household on this phone")}
        </button>
      </section>
    </div>
  );
}
