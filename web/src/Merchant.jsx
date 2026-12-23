import React, { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  QrCode,
  ReceiptText,
  ScanLine,
  ShieldCheck,
  Store,
  TicketX,
  TriangleAlert,
  WifiOff,
} from "lucide-react";
import {
  demoCard,
  getProgram,
  getShops,
  newShopAccount,
  onActivity,
  save,
  stroops,
} from "./ledger";
import {
  lastTill,
  newBill,
  openTill,
  paidTowards,
  postBill,
  takings,
} from "./till";
import { billLink, packShop, stillDue } from "./packet";
import { claimLink } from "./roster";
import Assist from "./Assist";
import { Collect, Queue } from "./Queue";
import { syncBook } from "./settle";
import { locale, phrase, say } from "./i18n";
import { AccountChoice } from "./Wallet";
import {
  AmountField,
  CopyButton,
  Link,
  Notice,
  Qr,
  ShopLabel,
  Stages,
  cash,
  clockTime,
  createStages,
  explain,
  kindChoices,
  openShops,
  tx,
  useCountdown,
  useOnline,
} from "./ui";

/** A shop that is not on the list yet makes an account and asks to be added. */
function Join({ program, found, onBack }) {
  const choices = kindChoices(found.allowed);
  const [name, setName] = useState(""),
    [category, setCategory] = useState(choices[0][0]),
    [details, setDetails] = useState(null),
    [wallet, setWallet] = useState(null),
    [busy, setBusy] = useState(""),
    [msg, setMsg] = useState(null);
  async function create(e) {
    e.preventDefault();
    setMsg(null);
    setBusy(
      wallet
        ? phrase("Checking the shop’s account")
        : phrase("Opening an account for the shop"),
    );
    try {
      const { source } = await newShopAccount(found.asset, setBusy, wallet);
      setDetails({ name: name.trim(), category, address: source });
    } catch (e) {
      setMsg(explain(e));
    } finally {
      setBusy("");
    }
  }
  if (details)
    return (
      <section className="panel">
        <h1>{say("Ask the agency.")}</h1>
        <p>
          {say(
            "Send these details to the agency running program #{program}. Two of its guardians approve the shop, then your till opens.",
            { program },
          )}
        </p>
        <div className="row">
          <span>{say("Shop")}</span>
          <b>{details.name}</b>
        </div>
        <CopyButton
          className="primary wide"
          text={packShop(details)}
          label={say("Copy shop details")}
          done={say("Details copied")}
        />
        <a
          className="outline wide"
          href={`/?merchant=${program}-${details.address}`}
        >
          {say("Open my till once approved")}
        </a>
        <p className="note under">
          {wallet
            ? say(
                "Payments go straight to your Varial wallet. The agency never sees its key.",
              )
            : say(
                "This browser holds the key to the shop’s test account. The agency never sees it.",
              )}
        </p>
      </section>
    );
  return (
    <section className="panel">
      <h1>{say("Add your shop.")}</h1>
      <p>
        {say("Two guardians of “{program}” have to approve it.", {
          program: found.name,
        })}
      </p>
      <form onSubmit={create}>
        <label className="field">
          <span>{say("Shop name")}</span>
          <input
            value={name}
            maxLength={40}
            placeholder={say("Corner Bakery")}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <div className="field">
          <span id="sells">{say("It sells")}</span>
          <div className="chips" role="group" aria-labelledby="sells">
            {choices.map(([bit, label]) => (
              <button
                type="button"
                key={bit}
                aria-pressed={category === bit}
                onClick={() => setCategory(bit)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="field">
          <span>{say("Where the money arrives")}</span>
          <AccountChoice
            label={say("Where the money arrives")}
            value={wallet}
            disabled={!!busy}
            onChange={setWallet}
          />
        </div>
        <Notice busy={busy} msg={msg} />
        <button className="primary wide" disabled={!!busy || !name.trim()}>
          {wallet ? say("Use this wallet") : say("Create shop account")}
        </button>
      </form>
      <button className="plain restart" onClick={onBack}>
        {say("Back")}
      </button>
    </section>
  );
}

function Setup({ start, error, onOpen }) {
  const [program, setProgram] = useState(start ? String(start) : ""),
    [found, setFound] = useState(null),
    [joining, setJoining] = useState(false),
    [demo, setDemo] = useState(""),
    [busy, setBusy] = useState(""),
    [msg, setMsg] = useState(
      error ? { kind: "error", text: say(error) } : null,
    );
  async function find(id) {
    const [{ p, asset }, shops] = await Promise.all([
      getProgram(id),
      getShops(id),
    ]);
    const allowed = Number(p.allowed_categories);
    setFound({
      name: p.name,
      asset,
      allowed,
      shops: openShops(allowed, shops),
    });
  }
  async function run(text, job) {
    setMsg(null);
    setBusy(text);
    try {
      await job();
    } catch (e) {
      setMsg(explain(e));
    } finally {
      setBusy("");
    }
  }
  const search = () =>
    run(phrase("Finding its shops"), () => find(Number(program)));
  useEffect(() => {
    if (start) search();
  }, []);
  const make = () =>
    run(phrase("Committing"), async () => {
      const card = await demoCard(setBusy);
      setDemo(claimLink(card));
      setProgram(String(card.program));
      await find(card.program);
    });
  if (joining)
    return (
      <div className="household">
        <Join
          program={Number(program)}
          found={found}
          onBack={() => setJoining(false)}
        />
      </div>
    );
  const making = busy && createStages("XLM").some(([k]) => busy.startsWith(k));
  return (
    <div className="household">
      <section className="panel">
        <div className="eyebrow">
          <Store size={16} /> {say("SHOP TILL")}
        </div>
        <h1>{found ? say("Which shop is this?") : say("Open a till.")}</h1>
        <p>
          {found
            ? say(
                "“{program}” pays these shops. Only two guardians together can add another.",
                { program: found.name },
              )
            : say(
                "Charge vouchers from any phone or tablet. There is nothing to install, and the money arrives in seconds.",
              )}
        </p>
        {found ? (
          <>
            <div className="picks">
              {found.shops.map((shop) => (
                <button
                  key={shop.address}
                  onClick={() =>
                    run(phrase("Opening the till"), () =>
                      onOpen(Number(program), shop.address, demo),
                    )
                  }
                  disabled={!!busy}
                >
                  <span>
                    <ShopLabel shop={{ ...shop, local: false }} />
                  </span>
                  <b>{shop.name}</b>
                  <ArrowRight size={17} />
                </button>
              ))}
            </div>
            <button className="plain restart" onClick={() => setJoining(true)}>
              {say("My shop is not listed")}
            </button>
          </>
        ) : making ? (
          <Stages list={createStages("XLM")} busy={busy} />
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              search();
            }}
          >
            <label className="field">
              <span>
                {say("Program number")} <small>{say("From the agency")}</small>
              </span>
              <input
                value={program}
                dir="ltr"
                inputMode="numeric"
                onChange={(e) => setProgram(e.target.value.replace(/\D/g, ""))}
              />
            </label>
            <button
              className="primary wide"
              disabled={!!busy || !program || program.length > 15}
            >
              {say("Find shops")} <ArrowRight size={18} />
            </button>
          </form>
        )}
        <Notice busy={making ? "" : busy} msg={msg} />
      </section>
      {!found && !making && (
        <section className="panel context tryit">
          <h3>
            <QrCode size={18} /> {say("Just looking around?")}
          </h3>
          <p className="note">
            {say(
              "This makes a small test program with a customer’s voucher, so you can try both sides. It takes about half a minute the first time.",
            )}
          </p>
          <button className="outline" disabled={!!busy} onClick={make}>
            {say("Use a demo program")}
          </button>
        </section>
      )}
    </div>
  );
}

/** What this shop has received today, read from public events. */
function Takings({ t, list }) {
  const today = new Date().setHours(0, 0, 0, 0) / 1000;
  const rows = (list || []).filter((e) => e.time >= today);
  const total = rows.reduce(
    (sum, e) => sum + stroops(e.amount.replace(/^0+(?=\d)/, "")),
    0n,
  );
  return (
    <section className="panel context takings">
      <h3>
        <ReceiptText size={18} /> {say("Today at this shop")}
      </h3>
      <div className="between">
        <strong>{list ? cash(Number(total) / 1e7, t.asset) : "—"}</strong>
        <span className="note">
          {say("Payments: {count}", { count: rows.length })}
        </span>
      </div>
      {rows.slice(0, 6).map((e) => (
        <div className="row" key={e.id}>
          <span>
            {new Date(e.time * 1000).toLocaleTimeString(locale(), {
              hour: "2-digit",
              minute: "2-digit",
            })}
            {e.reference
              ? " · " +
                say("bill {number}", { number: String(e.reference).slice(-4) })
              : ""}
          </span>
          <Link href={tx(e.hash)}>{cash(e.amount, t.asset)}</Link>
        </div>
      ))}
      <p className="note">
        {say(
          "Read from Stellar, so it includes every till this shop uses in this program.",
        )}
      </p>
    </section>
  );
}

/** Whether this till could check approvals if the connection dropped now. */
function Ready({ t }) {
  if (!t.book) return null;
  const known = Object.keys(t.book.accounts).length;
  return (
    <p className="note ready">
      <ShieldCheck size={15} />
      {say(
        "Works without a connection. Vouchers this till can check: {count}, updated {time}.",
        { count: known, time: clockTime(t.book.time) },
      )}
    </p>
  );
}

function Till({ t, onLeave }) {
  const [amount, setAmount] = useState(""),
    [bill, setBill] = useState(t.bill || null),
    [busy, setBusy] = useState(""),
    [msg, setMsg] = useState(null),
    [scanning, setScanning] = useState(false),
    [paid, setPaid] = useState(null),
    [list, setList] = useState(null),
    [collecting, setCollecting] = useState(false),
    [, redraw] = useState(0);
  const online = useOnline();
  const left = useCountdown(bill ? bill.expires : 0);
  const current = useRef();
  current.current = bill;
  const keep = (next) => {
    t.bill = next;
    setBill(next);
    return save(t);
  };
  const refresh = () =>
    takings(t)
      .then(setList)
      .catch(() => {});
  useEffect(() => {
    if (online) refresh();
  }, [online]);
  // Whatever a till needs to check approvals later is saved while it can be.
  useEffect(() => {
    if (!online) return;
    const sync = () =>
      !t.pending &&
      syncBook(t)
        .then(() => redraw((n) => n + 1))
        .catch(() => {});
    sync();
    const timer = setInterval(sync, 45000);
    return () => clearInterval(timer);
  }, [online, !!paid]);
  // The vault says when a bill is settled, whoever sent the payment.
  useEffect(() => {
    if (!bill || paid) return;
    let active = true,
      timer;
    const look = async () => {
      clearTimeout(timer);
      const got = await paidTowards(bill).catch(() => 0);
      if (!active) return;
      if (!got) return (timer = setTimeout(look, 1800));
      setPaid((now) => ({
        ...now,
        amount: got,
        reference: bill.reference,
        due: stillDue(bill, got),
      }));
      setScanning(false);
      setMsg(null);
      keep(null);
    };
    look();
    const stop = onActivity(t.program, look);
    return () => {
      active = false;
      clearTimeout(timer);
      stop();
    };
  }, [bill?.reference, !!paid]);
  // The receipt links to its transaction once the event is indexed.
  const proof = paid && list?.find((e) => e.reference === paid.reference);
  useEffect(() => {
    if (!paid || proof) return;
    refresh();
    const timer = setInterval(refresh, 2500);
    return () => clearInterval(timer);
  }, [paid?.reference, !!proof]);
  function charge(e) {
    e.preventDefault();
    return ask(amount);
  }
  async function ask(amount) {
    setMsg(null);
    let next;
    try {
      next = newBill(t, amount);
    } catch (e) {
      return setMsg({ kind: "blocked", text: say(e.message) });
    }
    if (online) setBusy(phrase("Getting a till code"));
    await keep(next);
    if (!online) return;
    try {
      const code = await postBill(t, next, setBusy);
      if (current.current?.reference === next.reference)
        await keep({ ...next, code });
    } catch (e) {
      // The QR code already works. Only typing the digits needs the ledger.
      setMsg({
        kind: "blocked",
        text: say("No till code: {reason}", { reason: say(e.message) }),
      });
    } finally {
      setBusy("");
    }
  }
  const value = bill && Number(bill.amount) / 1e7;
  if (scanning && bill)
    return (
      <Assist
        bill={{ ...bill, amount: value, name: t.name, asset: t.asset }}
        onCancel={() => setScanning(false)}
        onPaid={(rest) => {
          // The till may have seen the payment first and moved on since.
          const { reference } = bill;
          const open = current.current?.reference === reference;
          setPaid((now) =>
            open || now?.reference === reference
              ? { ...now, amount: value, reference, left: rest }
              : now,
          );
          if (!open) return;
          setScanning(false);
          keep(null);
        }}
      />
    );
  if (collecting && bill)
    return (
      <Collect
        t={t}
        bill={bill}
        online={online}
        onCancel={() => setCollecting(false)}
        onDone={(item) => {
          setCollecting(false);
          setBill(null);
          setMsg(null);
          setAmount("");
          setPaid({
            amount: Number(item.amount) / 1e7,
            reference: item.reference,
            offline: item.state === "queued",
          });
        }}
      />
    );
  if (paid?.offline)
    return (
      <div className="household">
        <section className="panel paid settled offline" role="status">
          <span>
            <ShieldCheck size={34} />
          </span>
          <h1>{cash(paid.amount, t.asset)}</h1>
          <p className="queuedbadge">
            {say("Verified offline · Queued for settlement")}
          </p>
          <p className="note">
            {say(
              "The customer’s signature and limits are correct. The money arrives when you settle, which has to be within 24 hours.",
            )}
          </p>
          <button className="primary wide" onClick={() => setPaid(null)}>
            {say("Next customer")} <ArrowRight size={18} />
          </button>
        </section>
        <Queue t={t} online={online} onChange={refresh} />
      </div>
    );
  if (paid?.due) {
    // Seven places, because a tiny number would print as 1e-7.
    const [got, due, total] = [paid.amount, paid.due, paid.amount + paid.due]
      .map((n) => n.toFixed(7))
      .map((n) => cash(n, t.asset));
    return (
      <div className="household">
        <section className="panel paid short" role="alert">
          <span>
            <TriangleAlert size={34} />
          </span>
          <h1>{say("This bill is not fully paid.")}</h1>
          <p>
            {say("{paid} of {total} arrived. {due} is missing.", {
              paid: got,
              total,
              due,
            })}
          </p>
          <p className="note">
            {say(
              "Do not hand over the goods yet. Charge the rest as a new bill.",
            )}
          </p>
          <button
            className="primary wide"
            onClick={() => {
              setPaid(null);
              ask(paid.due.toFixed(7));
            }}
          >
            {say("Charge {amount}", { amount: due })} <ArrowRight size={18} />
          </button>
          <button
            className="textbutton"
            onClick={() => {
              setPaid(null);
              setAmount("");
            }}
          >
            {say("Next customer")}
          </button>
        </section>
        <Takings t={t} list={list} />
      </div>
    );
  }
  if (paid)
    return (
      <div className="household">
        <section className="panel paid settled" role="status">
          <span>
            <Check size={34} />
          </span>
          <h1>{cash(paid.amount, t.asset)}</h1>
          <p>{say("settled on Stellar")}</p>
          <div className="row">
            <span>{say("Paid to")}</span>
            <b>{t.name}</b>
          </div>
          <div className="row">
            <span>{say("Bill")}</span>
            <b>{String(paid.reference).slice(-4)}</b>
          </div>
          {paid.left !== undefined && (
            <div className="row">
              <span>{say("Left on the card")}</span>
              <b>{cash(paid.left, t.asset)}</b>
            </div>
          )}
          <div className="row">
            <span>{say("Receipt")}</span>
            {proof ? (
              <Link href={tx(proof.hash)}>
                {say("Ledger {ledger}", { ledger: proof.ledger })}
              </Link>
            ) : (
              <span className="note">{say("Looking it up…")}</span>
            )}
          </div>
          <button
            className="primary wide"
            onClick={() => {
              setPaid(null);
              setAmount("");
            }}
          >
            {say("Next customer")} <ArrowRight size={18} />
          </button>
        </section>
        <Takings t={t} list={list} />
      </div>
    );
  if (bill)
    return (
      <div className="household">
        <section className="panel asking">
          <h1>{cash(value, t.asset)}</h1>
          <p>{t.name}</p>
          {left ? (
            <>
              <Qr text={billLink(bill)} label={say("QR code of this bill")} />
              {online ? (
                (bill.code || busy) && (
                  <div className="tillcode" aria-busy={!bill.code}>
                    <small>
                      {bill.code
                        ? say("Or type this code in the voucher")
                        : say(
                            "Getting a six-digit code. The QR code works now.",
                          )}
                    </small>
                    {bill.code ? (
                      <strong aria-label={say("Till code")} dir="ltr">
                        {bill.code.slice(0, 3) + " " + bill.code.slice(3)}
                      </strong>
                    ) : (
                      <span className="shimmer" />
                    )}
                  </div>
                )
              ) : (
                <p className="note">
                  {say(
                    "The customer scans this and approves. Then scan the code on their screen, or their printed card.",
                  )}
                </p>
              )}
              <p className="waiting" role="status">
                <i /> {say("Waiting for the customer · {time}", { time: left })}
              </p>
              {online ? (
                <>
                  <button
                    className="outline wide"
                    onClick={() => setScanning(true)}
                  >
                    <QrCode size={18} /> {say("Scan printed card")}
                  </button>
                  <button
                    className="outline wide"
                    onClick={() => setCollecting(true)}
                  >
                    <WifiOff size={18} />{" "}
                    {say("The customer has no connection")}
                  </button>
                </>
              ) : (
                <button
                  className="primary wide"
                  onClick={() => setCollecting(true)}
                >
                  <ScanLine size={18} /> {say("Scan the customer’s approval")}
                </button>
              )}
              {t.demo && (
                <a
                  className="outline wide demo"
                  href={t.demo}
                  target="_blank"
                  rel="noreferrer"
                >
                  {say("Open the demo customer’s voucher")}
                </a>
              )}
            </>
          ) : (
            <p role="alert">
              {say("This bill has expired. Nothing was charged.")}
            </p>
          )}
          <button
            className={left ? "outline wide cancel" : "primary wide"}
            onClick={() => {
              keep(null);
              setMsg(null);
            }}
          >
            {left ? say("Cancel this bill") : say("Write a new bill")}
          </button>
          <Notice msg={msg} />
        </section>
      </div>
    );
  return (
    <div className="household">
      <section className="panel">
        <div className="eyebrow">
          <Store size={16} /> <span>{t.name}</span>
        </div>
        <h1>{say("Enter the bill.")}</h1>
        <p>
          {say(
            "For vouchers of “{program}”. The customer approves the exact amount.",
            { program: t.programName },
          )}
        </p>
        {t.active ? (
          <form onSubmit={charge}>
            <label htmlFor="charge">{say("Amount")}</label>
            <AmountField
              id="charge"
              className="amount big"
              asset={t.asset}
              value={amount}
              placeholder={t.asset === "USDC" ? "12.50" : "20"}
              onChange={setAmount}
            />
            <button className="primary wide" disabled={!!busy || !amount}>
              {say("Charge voucher")} <ArrowRight size={18} />
            </button>
          </form>
        ) : (
          <p role="alert">
            {say(
              "Guardians have stopped payments to this shop. Contact the agency.",
            )}
          </p>
        )}
        <Notice busy={busy} msg={msg} />
        <button className="plain restart" onClick={onLeave}>
          {say("Use a different shop")}
        </button>
      </section>
      {!!t.queue?.length && <Queue t={t} online={online} onChange={refresh} />}
      {(online || list) && <Takings t={t} list={list} />}
      <Ready t={t} />
    </div>
  );
}

export default function Merchant({ at }) {
  const [t, setT] = useState(null),
    [state, setState] = useState("opening"),
    [error, setError] = useState("");
  const [program, shop] = at.split("-");
  async function open(id, address, demo) {
    const till = await openTill(id, address);
    if (demo) await save(Object.assign(till, { demo }));
    window.history.replaceState(null, "", `/?merchant=${id}-${address}`);
    setT(till);
  }
  useEffect(() => {
    (async () => {
      const known = shop
        ? [Number(program), shop]
        : !program && (await lastTill());
      if (known) await open(...known);
    })()
      .catch((e) => setError(e.message))
      .finally(() => setState("ready"));
  }, []);
  if (t)
    return (
      <Till
        key={t.store}
        t={t}
        onLeave={() => {
          window.history.replaceState(null, "", "/?merchant");
          setError("");
          setT(null);
        }}
      />
    );
  if (state === "opening")
    return (
      <section className="household panel stop">
        <TicketX size={30} hidden />
        <h2>{say("Opening the till")}</h2>
        <p role="status">{say("Reading the shop from Stellar Testnet…")}</p>
      </section>
    );
  return <Setup start={Number(program) || 0} error={error} onOpen={open} />;
}
