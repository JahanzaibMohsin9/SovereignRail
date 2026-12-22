import React, { useEffect, useState } from "react";
import {
  ArrowRight,
  Building2,
  ChevronDown,
  FileCheck2,
  Fingerprint,
  Globe2,
  KeyRound,
  LockKeyhole,
  Play,
  RotateCcw,
  ScanLine,
  ShieldCheck,
  Smartphone,
  Store,
  Wallet,
  WifiOff,
} from "lucide-react";
import {
  restore,
  begin,
  prepare,
  claim,
  pay,
  balance,
  snapshot,
  explorer,
  poolProgram,
} from "./ledger";
import {
  Approval,
  Checkout,
  History,
  Link,
  Notice,
  Sheet,
  Steps,
  Ticket,
  agencyRun,
  cash,
  confirmed,
  explain,
  figure,
  firstShop,
  guardianActions,
  guardianRun,
  recordedRuns,
  short,
  useOnline,
} from "./ui";
import {
  direction,
  languages,
  preferred,
  remember,
  say,
  setLanguage,
} from "./i18n";
import Agency from "./Agency";
import Cosign from "./Cosign";
import Enroll from "./Enroll";
import Household from "./Household";
import Merchant from "./Merchant";
import Assist from "./Assist";
import Pass from "./Pass";
import Report from "./Report";
import Verify from "./Verify";

const repo = "https://github.com/JahanzaibMohsin9/SovereignRail";
const steps = ["Fund program", "Claim voucher", "Pay merchant", "Check totals"];
function Replay() {
  const actions = guardianRun.events
    .filter((e) => e.kind === "guardian")
    .reverse()
    .map((e) => ({ ...e, label: guardianActions[e.action] }));
  const agency = agencyRun.receipt;
  return (
    <>
      <div className="lead">
        <h1>Recorded on Stellar. Check it yourself.</h1>
        <p>
          Every line below links to a public Testnet transaction. The saved copy
          works even if Testnet is slow.
        </p>
      </div>
      <Verify />
      <section className="sheet panel">
        <div className="eyebrow">AGENCY RUN · DEC 22, 2026</div>
        <h2>{agencyRun.households} households, one private list</h2>
        <p>
          A sample list was committed to one root. Three households claimed from
          their own browser profiles. A fourth used only a printed card, scanned
          by two shops through a simulated camera. A copied card and an altered
          card were refused.
        </p>
        <p>
          {figure(agency.unclaimed, agency.asset)} unclaimed +{" "}
          {figure(agency.outstanding, agency.asset)} in vouchers +{" "}
          {figure(agency.settled, agency.asset)} paid ={" "}
          {cash(agency.funded, agency.asset)}
        </p>
        <Link href={"/?report=" + agency.program}>Open the donor report</Link>
        <History log={agencyRun.log} />
      </section>
      <section className="sheet panel">
        <div className="eyebrow">SAVED EVIDENCE · DEC 22, 2026</div>
        <h2>Two verified purchases</h2>
        <p>
          These Testnet runs used separate fee sponsors, browser proofs and
          recipient approval. The passkey test used a virtual authenticator. The
          recording shows an earlier vault.
        </p>
        <a className="primary" href="/demo.mp4">
          <Play size={16} /> Watch the 69-second walkthrough
        </a>
        {recordedRuns.map(({ receipt: r, log }) => (
          <div className="record" key={r.asset}>
            <h3>
              {r.asset} ·{" "}
              {r.asset === "XLM" ? "Browser key" : "WebAuthn passkey"}
            </h3>
            <p>
              {figure(r.unclaimed, r.asset)} unclaimed +{" "}
              {figure(r.outstanding, r.asset)} in vouchers +{" "}
              {figure(r.settled, r.asset)} paid = {cash(r.funded, r.asset)}
            </p>
            <Link href={"/?receipt=" + r.program}>Check live totals</Link>
            <History log={log} />
          </div>
        ))}
      </section>
      <section className="sheet panel">
        <div className="eyebrow">GUARDIAN RUN · DEC 22, 2026</div>
        <h2>Signed in the browser, checked by Stellar</h2>
        <p>
          Each action below carried two ML-DSA-87 guardian signatures made in
          the browser. A claim was refused while the program was paused, two
          cancelled cards were refused, and one household claimed again in round
          2 with its first card. One browser held all three demonstration keys.
        </p>
        <Link href={"/?report=" + guardianRun.receipt.program}>
          Open the donor report
        </Link>
        <History log={actions} />
      </section>
      <section className="sheet panel">
        <div className="eyebrow">SPENDING PASS · DEC 22, 2026</div>
        <h2>A helper paid, then lost access</h2>
        <p>
          A household shared a key limited to one shop, 15 XLM and two
          purchases. The helper paid 10 XLM and was refused a further 6 XLM.
          After the household cancelled the pass, it stopped working.
        </p>
        <History log={guardianRun.pass} />
      </section>
    </>
  );
}
const tools = [
  [
    "agency",
    Building2,
    "Agency console",
    "Turn a household list into private claim cards.",
  ],
  [
    "merchant",
    Store,
    "Shop till",
    "Charge a voucher with a QR code or six digits.",
  ],
  [
    "guardian",
    ShieldCheck,
    "Guardian signer",
    "Review and co-sign a pause, a new shop or a refund.",
  ],
  [
    "enroll",
    Smartphone,
    "Self-enrollment",
    "Join a list with a secret only your phone knows.",
  ],
  [
    "assist",
    ScanLine,
    "Assisted checkout",
    "Help someone without a smartphone pay by card.",
  ],
  [
    "replay",
    FileCheck2,
    "Independent verifier",
    "Check the live vault yourself in a few seconds.",
  ],
];
/** The pages that one person opens for one job, so nobody has to know the links. */
const Tools = () => (
  <section className="tools-grid" aria-labelledby="tools-title">
    <h2 id="tools-title">Field tools &amp; roles</h2>
    <p>Each person opens one page, on any phone or computer.</p>
    <div>
      {tools.map(([page, Icon, title, text]) => (
        <a key={page} href={"/?" + page}>
          <Icon size={20} />
          <span>
            <b>{title}</b>
            <small>{text}</small>
          </span>
          <ArrowRight size={16} />
        </a>
      ))}
    </div>
  </section>
);
function Walkthrough() {
  const [s, setS] = useState(),
    [ready, setReady] = useState(false),
    [asset, setAsset] = useState("USDC"),
    [method, setMethod] = useState(false),
    [stipend, setStipend] = useState(false),
    [busy, setBusy] = useState(""),
    [msg, setMsg] = useState(),
    [amount, setAmount] = useState("0.20"),
    [paying, setPaying] = useState(false),
    [shop, setShop] = useState(0),
    [available, setAvailable] = useState(null),
    [fresh, setFresh] = useState(false),
    [view, setView] = useState(false);
  useEffect(() => {
    if (msg || busy)
      document
        .querySelector(".notice")
        ?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [msg, busy]);
  const applied = (label) => s?.log.some((t) => t.label === label);
  const claimed = applied("Claim");
  const paid = applied("Payment");
  const step = view ? 3 : claimed ? 2 : applied("Funding") ? 1 : 0;
  const denomination = asset === "XLM" ? 50 : 0.5;
  const limit = asset === "XLM" ? "20" : "0.20";
  const allowed = stipend ? 48 : 3;
  // The balance is read first, so a new step never appears without its amount.
  const sync = async (session) => {
    const left = session.log.some((t) => t.label === "Claim")
      ? await balance(session).catch(() => null)
      : null;
    setS(snapshot(session));
    setAsset(session.asset);
    setStipend(session.stipend);
    setMethod(!!session.identity.id);
    setAvailable(left);
  };
  useEffect(() => {
    restore()
      .then(async (session) => {
        if (session) {
          setAmount(session.asset === "USDC" ? "0.20" : "20");
          setShop(firstShop(session.stipend ? 48 : 3));
          await sync(session);
        }
      })
      .catch((e) => setMsg({ kind: "error", text: e.message }))
      .finally(() => setReady(true));
  }, []);
  async function run(action) {
    if (busy) return;
    if (action !== "resume" && s?.pending) {
      setMsg({
        kind: "blocked",
        text: "Check the pending transaction before continuing.",
      });
      return;
    }
    setMsg(null);
    setBusy("Preparing your session");
    setPaying(action === "pay");
    // Work on a copy. The screen changes once Stellar has confirmed the step.
    let current = snapshot(s);
    try {
      if (action === "start") {
        current ||= await begin(asset, method, stipend);
        setFresh(false);
        setS(snapshot(current));
        await prepare(current, setBusy);
        setAmount(limit);
        setShop(firstShop(allowed));
      } else if (action === "claim") {
        setBusy("Verifying the proof on Stellar");
        await claim(current);
      } else if (action === "resume") {
        setBusy("Checking the pending transaction");
        await prepare(current, setBusy);
      } else {
        setBusy("Checking policy and authorizing payment");
        await pay(current, shop, amount);
      }
      await sync(current);
      setMsg(confirmed(current.log.at(-1)));
    } catch (e) {
      if (current) await sync(current);
      setMsg(explain(e));
    } finally {
      setBusy("");
      setPaying(false);
    }
  }
  return (
    <>
      <Steps names={steps} step={step} />
      <div className="columns">
        <section className="panel task">
          {view ? (
            <>
              <div className="eyebrow">04 / ACCOUNTABILITY</div>
              <h1>Follow the funds.</h1>
              <p>
                Share this page with a donor. They can independently read
                program totals without an account or access to your device.
              </p>
              <button className="outline" onClick={() => setView(false)}>
                Back to checkout
              </button>
            </>
          ) : step === 0 ? (
            <>
              <div className="eyebrow">
                <Globe2 size={16} /> STELLAR TESTNET · GUIDED DEMO
              </div>
              <h1>
                {stipend ? (
                  "Benefits with clear limits."
                ) : (
                  <>
                    Verifiable aid.
                    <br />
                    <em>Private eligibility.</em>
                  </>
                )}
              </h1>
              <p>
                {stipend ? "Fund an employee stipend" : "Fund a relief program"}
                , prove eligibility in your browser and pay an approved
                merchant. No wallet or XLM required from the recipient.
              </p>
              <fieldset disabled={!!busy || !!s || !ready}>
                <div className="between">
                  <b>Program funding</b>
                  <span className="note">Test assets only</span>
                </div>
                <div className="choice">
                  {["USDC", "XLM"].map((t) => (
                    <button
                      key={t}
                      aria-pressed={asset === t}
                      onClick={() => setAsset(t)}
                    >
                      {t === "XLM" ? "500 XLM" : cash(5, t)}
                    </button>
                  ))}
                </div>
                <b>Purchase approval</b>
                <Approval passkey={method} onChange={setMethod} />
                <details>
                  <summary>Program options</summary>
                  <label>
                    <input
                      type="checkbox"
                      checked={stipend}
                      onChange={(e) => setStipend(e.target.checked)}
                    />{" "}
                    Run employee benefits instead of relief
                  </label>
                </details>
              </fieldset>
              <button
                className="primary wide"
                disabled={!ready || !!busy}
                onClick={() => run("start")}
              >
                {s ? "Resume setup" : "Start live demo"}
                <ArrowRight size={18} />
              </button>
              <a className="handoff" href="/?agency">
                <Building2 size={20} />
                <span>
                  <b>Running a program for many households?</b>
                  <small>Import a list and hand out private claim cards.</small>
                </span>
                <ArrowRight size={18} />
              </a>
              {fresh && (
                <button className="plain" onClick={() => location.reload()}>
                  Return to previous session
                </button>
              )}
            </>
          ) : step === 1 ? (
            <>
              <div className="eyebrow">02 / RECIPIENT</div>
              <h1>Claim your voucher.</h1>
              <p>
                Your eligibility proof was generated locally in {s.provingMs}{" "}
                ms. The vault checks it against the funded program. Your sponsor
                pays the network fee.
              </p>
              <div className="info">
                <ShieldCheck />
                <div>
                  <b>One claim per credential</b>
                  <p>
                    Each claim leaves an anonymous code that works once. After
                    claiming, try using it again.
                  </p>
                </div>
              </div>
              <button
                className="primary wide"
                disabled={!!busy}
                onClick={() => run("claim")}
              >
                Claim {cash(denomination, asset)} <ArrowRight size={18} />
              </button>
            </>
          ) : (
            <>
              <div className="eyebrow">03 / MERCHANT CHECKOUT</div>
              <h1>
                {paying
                  ? "Settling payment…"
                  : paid
                    ? "Payment settled."
                    : "Choose a merchant."}
              </h1>
              <p>
                {paid && !paying
                  ? "Your voucher balance reflects the confirmed payment. Open the live totals to check the entire pool."
                  : stipend
                    ? "Try the grocer to test the restriction, then pay for software."
                    : "Try the airline to test the restriction, then pay the grocer."}
              </p>
              <button
                className="plain"
                disabled={!!busy}
                onClick={() => run("claim")}
              >
                <RotateCcw size={15} /> Try duplicate claim
              </button>
              <fieldset disabled={!!busy}>
                <Checkout
                  allowed={allowed}
                  quiet
                  shop={shop}
                  onShop={(next) => {
                    setShop(next);
                    setMsg(null);
                  }}
                  amount={amount}
                  onAmount={setAmount}
                  asset={asset}
                />
              </fieldset>
              <button
                className={paid && !paying ? "outline wide" : "primary wide"}
                disabled={!!busy || available === 0}
                onClick={() => run("pay")}
              >
                {method ? <Fingerprint size={18} /> : <KeyRound size={17} />}{" "}
                Approve {cash(amount, asset)}
              </button>
              {paid && !paying && (
                <button
                  className="primary wide"
                  disabled={!!busy}
                  onClick={() => {
                    setMsg(null);
                    setView(true);
                  }}
                >
                  Check live totals <ArrowRight size={18} />
                </button>
              )}
            </>
          )}
          <Notice busy={busy} msg={msg} />
          {s?.pending && !busy && (
            <button className="plain" onClick={() => run("resume")}>
              Check confirmation
            </button>
          )}
          {s && !busy && (
            <button
              className="plain restart"
              onClick={() => {
                if (
                  confirm(
                    "Replace this Testnet session? Once you start another, you lose access to this voucher in this browser.",
                  )
                ) {
                  setS(null);
                  setFresh(true);
                  setView(false);
                  setMsg(null);
                  setAvailable(null);
                }
              }}
            >
              Start another session
            </button>
          )}
        </section>
        {view ? (
          <Sheet id={s.program} log={s.log} heading="h2" />
        ) : (
          <aside>
            <Ticket
              title={stipend ? "WORK BENEFIT" : "RELIEF VOUCHER"}
              status={
                claimed ? "Issued" : s?.owner ? "Ready to claim" : "Preview"
              }
              amount={claimed ? (available ?? "—") : denomination}
              asset={asset}
              caption={claimed ? "Available to spend" : "Voucher value"}
              purpose={stipend ? "Travel & software" : "Food & medicine"}
            />
            <section className="panel context">
              <h3 className="number">
                {s ? "Program #" + s.program : "How the demo works"}
              </h3>
              {s ? (
                <>
                  <div className="row">
                    <span>Proof generation</span>
                    <b>{s.provingMs ? s.provingMs + " ms" : "Pending"}</b>
                  </div>
                  <div className="row">
                    <span>Fee payer</span>
                    <Link href={explorer + "/account/" + s.source}>
                      Sponsor {short(s.source)}
                    </Link>
                  </div>
                  {s.owner && (
                    <div className="row">
                      <span>Recipient</span>
                      <Link href={explorer + "/contract/" + s.owner}>
                        {short(s.owner)}
                      </Link>
                    </div>
                  )}
                  {s.log.length > 0 && <History log={s.log} />}
                </>
              ) : (
                <>
                  {[
                    [
                      Wallet,
                      "An isolated test pool",
                      "A separate faucet-funded sponsor pays every fee.",
                    ],
                    [
                      LockKeyhole,
                      "Local proof generation",
                      "Your eligibility secret stays in this browser.",
                    ],
                    [
                      FileCheck2,
                      "Totals anyone can check",
                      "Compare every balance with the Stellar vault.",
                    ],
                  ].map(([Icon, title, detail]) => (
                    <div key={title} className="feature">
                      <Icon size={20} />
                      <div>
                        <b>{title}</b>
                        <small>{detail}</small>
                      </div>
                    </div>
                  ))}
                  <Link href="/demo.mp4">Watch the walkthrough</Link>
                </>
              )}
            </section>
          </aside>
        )}
      </div>
      <Tools />
    </>
  );
}
export default function App() {
  const q = new URLSearchParams(location.search);
  const pages =
    "receipt report fund replay agency claim voucher assist pass pay merchant guardian enroll".split(
      " ",
    );
  const page = pages.find((k) => q.has(k));
  const id =
    q.get("receipt") ||
    q.get("report") ||
    // The bare page opens the same recorded report as the menu.
    (page === "report" && agencyRun.receipt.program) ||
    poolProgram(q.get("fund") || "");
  const household = ["claim", "voucher", "pass", "pay"].includes(page);
  // Pages that one person opens for one job.
  const alone =
    household || ["assist", "merchant", "guardian", "enroll"].includes(page);
  // Shown beside the agency console, which already has the menu.
  const embedded = window.self !== window.top;
  // The pages for households and shops. The rest is for agencies and donors.
  const translated = alone && page !== "guardian";
  const [lang, setLang] = useState(() =>
    translated ? preferred(q.get("lang")) : "en",
  );
  setLanguage(lang);
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = direction(lang);
    if (translated) remember(lang);
  }, [lang]);
  const online = useOnline();
  return (
    <>
      <header hidden={embedded}>
        <nav>
          <a href="/" className="logo">
            <span dir="ltr">
              <i />
              <i />
            </span>
            SovereignRail
          </a>
          {!alone && (
            <div className="tabs">
              <a href="/" aria-current={!page}>
                Live demo
              </a>
              <a href="/?agency" aria-current={page === "agency"}>
                Agency
              </a>
              <a
                href={"/?report=" + agencyRun.receipt.program}
                aria-current={["receipt", "report", "fund"].includes(page)}
              >
                Donor report
              </a>
              <a href="/?replay" aria-current={page === "replay"}>
                Evidence
              </a>
            </div>
          )}
          {translated && (
            <label className="language">
              <Globe2 size={16} aria-hidden />
              <ChevronDown size={14} aria-hidden />
              <select
                aria-label={say("Language")}
                value={lang}
                onChange={(e) => setLang(e.target.value)}
              >
                {Object.entries(languages).map(([code, name]) => (
                  <option key={code} value={code}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <span className="network">
            <i />
            Testnet
          </span>
        </nav>
      </header>
      {!online && (
        <p className="offlinebar" role="status">
          <WifiOff size={16} /> {say("Offline mode · working locally")}
        </p>
      )}
      <main>
        {["receipt", "report", "fund"].includes(page) ? (
          !/^[0-9]{1,19}$/.test(id) ? (
            <p>
              {page === "fund"
                ? "This address is not a pool of this vault."
                : "Invalid program number."}
            </p>
          ) : page === "receipt" ? (
            <Sheet id={id} />
          ) : (
            <Report id={id} invited={page === "fund"} />
          )
        ) : page === "replay" ? (
          <Replay />
        ) : page === "agency" ? (
          <Agency />
        ) : page === "assist" ? (
          <Assist />
        ) : page === "merchant" ? (
          <Merchant at={q.get("merchant")} />
        ) : page === "guardian" ? (
          <Cosign />
        ) : page === "enroll" ? (
          <Enroll />
        ) : page === "pass" ? (
          <Pass saved={q.get("pass")} />
        ) : household ? (
          <Household saved={q.get("voucher")} paying={page === "pay"} />
        ) : (
          <Walkthrough />
        )}
      </main>
      <footer hidden={embedded}>
        <span>
          {say(
            "Synthetic eligibility · Addresses, amounts and timing are public.",
          )}
        </span>
        <Link href={repo}>{say("Source code")}</Link>
      </footer>
    </>
  );
}
