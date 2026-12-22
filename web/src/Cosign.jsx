import React, { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  Download,
  FileUp,
  Inbox,
  KeyRound,
  PenLine,
  ShieldCheck,
  TriangleAlert,
} from "lucide-react";
import {
  enough,
  exportGuardian,
  guarded,
  importGuardian,
  inspect,
  newGuardian,
  ownRequest,
  restoreGuardian,
  returnMoney,
  sendRequest,
  signRequest,
  toText,
} from "./ceremony";
import { MIN_PASSWORD } from "./backup-file";
import { fingerprint, frameReader, packKey } from "./packet";
import { ReadCode } from "./Scanner";
import ShareRequest from "./Share";
import {
  CopyButton,
  Dialog,
  Explain,
  Notice,
  cash,
  confirmed,
  explain,
  plural,
  policy,
  saveFile,
  short,
} from "./ui";

/** A change in plain words, from facts this device read for itself. */
function words(c, data) {
  const money = cash(data.unclaimed, data.asset);
  if (c.kind === "pause")
    return c.paused
      ? [
          "Pause the program",
          "Every claim and payment stops until it is resumed.",
        ]
      : ["Resume the program", "Claims and payments work again."];
  if (c.kind === "close")
    return [
      "Close claims now",
      `This cannot be undone. ${money} can then go back to its donors, and nowhere else.`,
    ];
  if (c.kind === "round")
    return [
      `Open round ${c.epoch}`,
      c.sameList
        ? "Every card on the current list can claim once more."
        : "This also replaces the household list. Ask the agency why before you sign.",
      !c.sameList,
    ];
  if (c.kind === "cancel")
    return [
      `Cancel ${plural(c.markers.length, "claim card")}`,
      `Anonymous code ${c.markers.map((m) => m.slice(0, 8)).join(", ")}. The code does not say whose card it is, so ask the agency.`,
    ];
  return c.active
    ? [
        `Let vouchers pay ${c.name}`,
        `${policy(c.category)[0]} shop, account ${short(c.address)}.${c.known && c.known.name !== c.name ? ` It is now listed as ${c.known.name}.` : ""}`,
      ]
    : [
        `Stop payments to ${c.name}`,
        `Account ${short(c.address)}. Vouchers can no longer pay it.`,
      ];
}
const finished = (c) =>
  c.kind === "pause"
    ? c.paused
      ? "The program is paused."
      : "The program is running again."
    : c.kind === "close"
      ? "Claims are closed."
      : c.kind === "round"
        ? `Round ${c.epoch} is open.`
        : c.kind === "cancel"
          ? "The card is cancelled."
          : c.active
            ? `${c.name} is approved.`
            : `${c.name} is stopped.`;

/** The two reasons to open this page. */
const ways = [
  [
    "review",
    Inbox,
    "Review a request I was sent",
    "The agency or another guardian sent you a link, a file or a QR code. You see what it does before you sign.",
  ],
  [
    "start",
    PenLine,
    "Start a request myself",
    "You have a program number. Pause it, close its claims, or return unclaimed money to its donors.",
  ],
];

function KeySetup({ onReady }) {
  const [name, setName] = useState(""),
    [restoring, setRestoring] = useState(false),
    [file, setFile] = useState(null),
    [password, setPassword] = useState(""),
    [busy, setBusy] = useState(""),
    [msg, setMsg] = useState(null);
  async function go(e) {
    e.preventDefault();
    setMsg(null);
    setBusy(restoring ? "Opening your key" : "Making a key on this device");
    try {
      onReady(
        restoring
          ? await importGuardian(await file.text(), password)
          : await newGuardian(name.trim()),
      );
    } catch (e) {
      setMsg({ kind: "error", text: e.message });
      setBusy("");
    }
  }
  return (
    <section className="panel">
      <div className="eyebrow">
        <ShieldCheck size={16} /> GUARDIAN
      </div>
      <h1>Hold one of the keys.</h1>
      <p>
        A program has three guardians. Two must agree before it can be paused,
        changed or closed. Your key is made here and stays on this device.
      </p>
      <form onSubmit={go}>
        {restoring ? (
          <>
            <label className="field file">
              <span>Key file</span>
              <input
                type="file"
                accept=".json,application/json"
                onChange={(e) => setFile(e.target.files[0] || null)}
              />
            </label>
            <label className="field">
              <span>Its password</span>
              <input
                type="password"
                value={password}
                autoComplete="current-password"
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
          </>
        ) : (
          <label className="field">
            <span>Your organization</span>
            <input
              value={name}
              maxLength={60}
              placeholder="Independent auditor or partner NGO"
              onChange={(e) => setName(e.target.value)}
            />
          </label>
        )}
        <button
          className="primary wide"
          disabled={!!busy || (restoring ? !file || !password : !name.trim())}
        >
          {restoring ? "Open my key" : "Create my key"} <ArrowRight size={18} />
        </button>
      </form>
      <Notice busy={busy} msg={msg} />
      <button
        className="plain restart"
        onClick={() => setRestoring(!restoring)}
      >
        {restoring ? "Make a new key instead" : "I have a key file"}
      </button>
      <div className="uses">
        <h3>With your key you can</h3>
        {ways.map(([way, Icon, title, text]) => (
          <div key={way} className="feature">
            <Icon size={18} />
            <div>
              <b>{title}</b>
              <small>{text}</small>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function BackUpKey({ g, onClose }) {
  const [password, setPassword] = useState(""),
    [busy, setBusy] = useState(false);
  async function go(e) {
    e.preventDefault();
    setBusy(true);
    saveFile(
      "guardian-key.json",
      await exportGuardian(g, password),
      "application/json",
    );
    onClose();
  }
  return (
    <Dialog label="Back up your key" onClose={onClose}>
      <h2>Back up your key</h2>
      <p>The file is encrypted with a password before it leaves this page.</p>
      <form onSubmit={go}>
        <label className="field">
          <span>Password</span>
          <input
            type="password"
            value={password}
            autoComplete="new-password"
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        <button
          className="primary wide"
          disabled={busy || password.length < MIN_PASSWORD}
        >
          <Download size={18} /> {busy ? "Encrypting…" : "Download key file"}
        </button>
      </form>
      <p className="note under">
        At least {MIN_PASSWORD} characters. Nobody can recover it for you.
      </p>
    </Dialog>
  );
}

/** Read a request from a link, a file, a paste or a moving QR code. */
function OpenRequest({ busy, onText }) {
  const reader = useRef(frameReader());
  const [part, setPart] = useState(null),
    file = useRef();
  return (
    <>
      <ReadCode
        button="Scan a request"
        label="Or paste a request"
        disabled={busy}
        onRead={(value) => {
          const frame = reader.current(value);
          if (!frame) {
            onText(value);
            return true;
          }
          setPart(frame.text ? null : frame);
          if (frame.text) onText(frame.text);
          return !!frame.text;
        }}
      />
      {part && (
        <p className="note" role="status">
          {part.got} of {part.of} parts read. Keep the camera steady.
        </p>
      )}
      <button
        className="plain filepick"
        disabled={busy}
        onClick={() => file.current.click()}
      >
        <FileUp size={15} /> Open a request file
      </button>
      <input
        ref={file}
        type="file"
        hidden
        accept=".json,application/json,text/plain"
        aria-label="Request file"
        onChange={async (e) => {
          if (e.target.files[0]) onText(await e.target.files[0].text());
          e.target.value = "";
        }}
      />
    </>
  );
}

/** Act on a program without waiting for the agency to ask. */
function Watch({ g, busy, run, onRequest, onReturned }) {
  const [program, setProgram] = useState(""),
    [found, setFound] = useState(null);
  const look = () =>
    run("Reading the program", async () => {
      const next = await guarded(g, Number(program));
      if (next.mine < 0)
        throw Error("Your key is not one of this program’s guardians.");
      setFound(next);
    });
  const ask = (kind) =>
    run("Reading the vault", async () =>
      onRequest(await ownRequest(g, Number(program), kind)),
    );
  const data = found?.data;
  const over = data && data.expires * 1000 <= Date.now();
  return (
    <>
      {data ? (
        <>
          <div className="row">
            <span>{data.name}</span>
            <b>{data.paused ? "Paused" : over ? "Claims closed" : "Open"}</b>
          </div>
          <div className="row">
            <span>Not claimed yet</span>
            <b>{cash(data.unclaimed, data.asset)}</b>
          </div>
          <div className="actions">
            <button
              className="outline"
              disabled={busy}
              onClick={() => ask(data.paused ? "resume" : "pause")}
            >
              {data.paused ? "Resume program" : "Pause program"}
            </button>
            {!over ? (
              <button
                className="outline"
                disabled={busy}
                onClick={() => ask("close")}
              >
                Close claims
              </button>
            ) : (
              Number(data.unclaimed) > 0 && (
                <button
                  className="outline"
                  disabled={busy}
                  onClick={() =>
                    run("Returning the money", async (update) => {
                      onReturned(
                        await returnMoney(g, Number(program), update),
                        data,
                      );
                    })
                  }
                >
                  Return money to donors
                </button>
              )
            )}
          </div>
        </>
      ) : (
        <form
          className="field paste"
          onSubmit={(e) => {
            e.preventDefault();
            look();
          }}
        >
          <label>
            Program number
            <input
              value={program}
              inputMode="numeric"
              maxLength={15}
              onChange={(e) => setProgram(e.target.value.replace(/\D/g, ""))}
            />
          </label>
          <button className="outline" disabled={busy || !program}>
            Check
          </button>
        </form>
      )}
    </>
  );
}

function Review({ g, request, busy, onSign, onSend, onClose }) {
  const { data, facts, mine, names, approvals, threshold, state } = request;
  const signed = Object.keys(approvals).map(Number);
  const done = signed.includes(mine);
  const last = signed.length + (done ? 0 : 1) >= threshold;
  const count = threshold - signed.length;
  return (
    <section className="panel">
      <div className="eyebrow">
        <ShieldCheck size={16} /> SIGNING REQUEST
      </div>
      <h1>{done ? "You have signed." : "Do you approve this?"}</h1>
      <p>
        {data.name} · program #{data.program}
      </p>
      <ul className="asked">
        {facts.map((c, i) => {
          const [title, text, warn] = words(c, data);
          return (
            <li key={i} className={warn ? "warn" : ""}>
              {warn && <TriangleAlert size={18} />}
              <div>
                <b>{title}</b>
                <p>{text}</p>
              </div>
            </li>
          );
        })}
      </ul>
      <ul className="checks">
        <li>
          <Check size={16} />
          <span>
            This device rebuilt the message from the live vault, and it matches
            the request exactly.
          </span>
        </li>
        {signed
          .filter((i) => i !== mine)
          .map((i) => (
            <li key={i}>
              <Check size={16} />
              <span>
                <b>{names[i]}</b> has signed. The signature was checked here.
              </span>
            </li>
          ))}
        <li className={mine < 0 ? "warn" : ""}>
          {mine < 0 ? <TriangleAlert size={16} /> : <Check size={16} />}
          <span>
            {mine < 0
              ? "Your key is not one of this program’s guardians."
              : `You are guardian ${mine + 1} of ${names.length} in the vault.`}
          </span>
        </li>
      </ul>
      {state !== "open" ? (
        <p role="alert">
          {state === "done"
            ? "This change is already on Stellar. There is nothing left to sign."
            : "The program has changed since this request was made. Ask for a new one."}
        </p>
      ) : mine < 0 ? null : !done ? (
        <>
          <button
            className="primary wide"
            disabled={busy}
            onClick={() => onSign(last)}
          >
            <PenLine size={17} />{" "}
            {last ? "Sign and send to Stellar" : "Sign this request"}
          </button>
          {last && (
            <button
              className="outline wide"
              disabled={busy}
              onClick={() => onSign(false)}
            >
              Sign and hand it back instead
            </button>
          )}
        </>
      ) : (
        <>
          <p className="note under">
            {count > 0
              ? `${plural(count, "more signature")} needed. Pass the request to another guardian.`
              : "Enough guardians have signed. Hand it back, or send it to Stellar yourself."}
          </p>
          {count <= 0 && (
            <button
              className="outline wide"
              disabled={busy}
              onClick={() => onSend(request)}
            >
              Send to Stellar
            </button>
          )}
          <ShareRequest text={toText(request)} program={data.program} />
        </>
      )}
      <Explain title="Show the exact bytes">
        {request.steps.map((step) => (
          <code className="bytes" key={step.message}>
            {step.message}
          </code>
        ))}
        <p>
          In order: the network, the vault’s address, the action, the program, a
          counter that makes each signature work once, and the details. Signed
          with FIPS 204 ML-DSA-87.
        </p>
      </Explain>
      <button className="plain restart" disabled={busy} onClick={onClose}>
        {done ? "Back" : "Do not sign"}
      </button>
    </section>
  );
}

export default function Cosign() {
  const [g, setG] = useState(null),
    [ready, setReady] = useState(false),
    [mark, setMark] = useState(""),
    [text, setText] = useState(() => location.hash.slice(1)),
    [request, setRequest] = useState(null),
    [task, setTask] = useState("review"),
    [saving, setSaving] = useState(false),
    [result, setResult] = useState(null),
    [busy, setBusy] = useState(""),
    [msg, setMsg] = useState(null);
  async function run(label, job) {
    setMsg(null);
    setBusy(label);
    try {
      await job(setBusy);
    } catch (e) {
      setMsg(explain(e));
    } finally {
      setBusy("");
    }
  }
  const open = (value) =>
    run("Checking the request against the vault", async () => {
      setText("");
      setRequest(await inspect(value, g));
    });
  useEffect(() => {
    window.history.replaceState(null, "", "/?guardian");
    restoreGuardian()
      .then((saved) => saved && setG(saved))
      .finally(() => setReady(true));
    // Opening another request in this tab changes only the part after #.
    const next = () => {
      setText(location.hash.slice(1));
      window.history.replaceState(null, "", "/?guardian");
    };
    window.addEventListener("hashchange", next);
    return () => window.removeEventListener("hashchange", next);
  }, []);
  useEffect(() => {
    if (!g) return;
    fingerprint(g.key).then(setMark);
    if (text) open(text);
  }, [g, text]);
  if (!ready) return null;
  if (!g)
    return (
      <div className="household">
        <KeySetup onReady={setG} />
      </div>
    );
  async function send(signed) {
    await run("Sending to Stellar", async (update) => {
      setRequest(signed);
      const next = await sendRequest(g, signed, update);
      setResult({
        title: finished(signed.facts.at(-1)),
        text: `${Object.keys(signed.approvals).length} guardians on separate devices agreed, and the vault checked both signatures.`,
        log: next.log.at(-1),
      });
      setRequest(null);
    });
  }
  async function sign(sendIt) {
    let signed;
    await run("Signing on this device", async () => {
      signed = await signRequest(g, request);
      setRequest(signed);
    });
    if (signed && sendIt && enough(signed)) await send(signed);
  }
  if (result)
    return (
      <div className="household">
        <section className="panel paid settled">
          <span>
            <Check size={32} />
          </span>
          <h1>{result.title}</h1>
          <p>{result.text}</p>
          <Notice msg={result.log && confirmed(result.log)} />
          <button className="primary wide" onClick={() => setResult(null)}>
            Done
          </button>
        </section>
      </div>
    );
  return (
    <div className="household">
      {request ? (
        <>
          <Review
            g={g}
            request={request}
            busy={!!busy}
            onSign={sign}
            onSend={send}
            onClose={() => setRequest(null)}
          />
          <Notice busy={busy} msg={msg} />
        </>
      ) : (
        <>
          <section className="panel">
            <div className="eyebrow">
              <ShieldCheck size={16} /> <span>{g.name}</span>
            </div>
            <h1>What do you need to do?</h1>
            <div className="modes stacked" role="group" aria-label="Your task">
              {ways.map(([way, Icon, title, text]) => (
                <button
                  key={way}
                  aria-pressed={task === way}
                  onClick={() => {
                    setTask(way);
                    setMsg(null);
                  }}
                >
                  <Icon size={18} />
                  <span>
                    <b>{title}</b>
                    <small>{text}</small>
                  </span>
                </button>
              ))}
            </div>
            {task === "review" ? (
              <OpenRequest busy={!!busy} onText={open} />
            ) : (
              <Watch
                g={g}
                busy={!!busy}
                run={run}
                onRequest={setRequest}
                onReturned={(next, data) =>
                  setResult({
                    title: "The money is back with its donors.",
                    text: `${cash(data.unclaimed, data.asset)} was returned in exact shares.`,
                    log: next.log.at(-1),
                  })
                }
              />
            )}
            <Notice busy={busy} msg={msg} />
          </section>
          <section className="panel context">
            <h3>
              <KeyRound size={18} /> Your guardian key
            </h3>
            <div className="row">
              <span>Fingerprint</span>
              <code>{mark}</code>
            </div>
            <p className="note">
              Give the public key to the agency before it creates the program.
              Read the fingerprint aloud to make sure it arrived unchanged.
            </p>
            <div className="actions">
              <CopyButton
                className="primary"
                text={packKey(g)}
                label="Copy public key"
                done="Key copied"
              />
              <button className="outline" onClick={() => setSaving(true)}>
                <Download size={16} /> Back up key
              </button>
            </div>
          </section>
        </>
      )}
      {saving && <BackUpKey g={g} onClose={() => setSaving(false)} />}
    </div>
  );
}
