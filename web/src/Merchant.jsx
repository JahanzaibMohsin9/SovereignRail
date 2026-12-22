import React, { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  QrCode,
  ReceiptText,
  Store,
  TicketX,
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
import { billLink, packShop } from "./packet";
import { claimLink } from "./roster";
import Assist from "./Assist";
import {
  CopyButton,
  Link,
  Notice,
  Qr,
  ShopLabel,
  Stages,
  cash,
  createStages,
  explain,
  kindChoices,
  openShops,
  plural,
  tx,
  useCountdown,
} from "./ui";

/** A shop that is not on the list yet makes an account and asks to be added. */
function Join({ program, found, onBack }) {
  const choices = kindChoices(found.allowed);
  const [name, setName] = useState(""),
    [category, setCategory] = useState(choices[0][0]),
    [details, setDetails] = useState(null),
    [busy, setBusy] = useState(""),
    [msg, setMsg] = useState(null);
  async function create(e) {
    e.preventDefault();
    setMsg(null);
    setBusy("Opening an account for the shop");
    try {
      const { source } = await newShopAccount(found.asset, setBusy);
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
        <h1>Ask the agency.</h1>
        <p>
          Send these details to the agency running program #{program}. Two of
          its guardians approve the shop, then your till opens.
        </p>
        <div className="row">
          <span>Shop</span>
          <b>{details.name}</b>
        </div>
        <CopyButton
          className="primary wide"
          text={packShop(details)}
          label="Copy shop details"
          done="Details copied"
        />
        <a
          className="outline wide"
          href={`/?merchant=${program}-${details.address}`}
        >
          Open my till once approved
        </a>
        <p className="note under">
          This browser holds the key to the shop’s test account. The agency
          never sees it.
        </p>
      </section>
    );
  return (
    <section className="panel">
      <h1>Add your shop.</h1>
      <p>Two guardians of “{found.name}” have to approve it.</p>
      <form onSubmit={create}>
        <label className="field">
          <span>Shop name</span>
          <input
            value={name}
            maxLength={40}
            placeholder="Corner Bakery"
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <div className="field">
          <span id="sells">It sells</span>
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
        <Notice busy={busy} msg={msg} />
        <button className="primary wide" disabled={!!busy || !name.trim()}>
          Create shop account
        </button>
      </form>
      <button className="plain restart" onClick={onBack}>
        Back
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
    [msg, setMsg] = useState(error ? { kind: "error", text: error } : null);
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
  const search = () => run("Finding its shops", () => find(Number(program)));
  useEffect(() => {
    if (start) search();
  }, []);
  const make = () =>
    run("Committing", async () => {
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
          <Store size={16} /> SHOP TILL
        </div>
        <h1>{found ? "Which shop is this?" : "Open a till."}</h1>
        <p>
          {found
            ? `“${found.name}” pays these shops. Only two guardians together can add another.`
            : "Charge vouchers from any phone or tablet. There is nothing to install, and the money arrives in seconds."}
        </p>
        {found ? (
          <>
            <div className="picks">
              {found.shops.map((shop) => (
                <button
                  key={shop.address}
                  onClick={() =>
                    run("Opening the till", () =>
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
              My shop is not listed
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
                Program number <small>From the agency</small>
              </span>
              <input
                value={program}
                inputMode="numeric"
                onChange={(e) => setProgram(e.target.value.replace(/\D/g, ""))}
              />
            </label>
            <button
              className="primary wide"
              disabled={!!busy || !program || program.length > 15}
            >
              Find shops <ArrowRight size={18} />
            </button>
          </form>
        )}
        <Notice busy={making ? "" : busy} msg={msg} />
      </section>
      {!found && !making && (
        <section className="panel context tryit">
          <h3>
            <QrCode size={18} /> Just looking around?
          </h3>
          <p className="note">
            This makes a small test program with a customer’s voucher, so you
            can try both sides. It takes about half a minute the first time.
          </p>
          <button className="outline" disabled={!!busy} onClick={make}>
            Use a demo program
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
        <ReceiptText size={18} /> Today at this shop
      </h3>
      <div className="between">
        <strong>{list ? cash(Number(total) / 1e7, t.asset) : "—"}</strong>
        <span className="note">{plural(rows.length, "payment")}</span>
      </div>
      {rows.slice(0, 6).map((e) => (
        <div className="row" key={e.id}>
          <span>
            {new Date(e.time * 1000).toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            })}
            {e.reference ? ` · bill ${String(e.reference).slice(-4)}` : ""}
          </span>
          <Link href={tx(e.hash)}>{cash(e.amount, t.asset)}</Link>
        </div>
      ))}
      <p className="note">
        Read from Stellar, so it includes every till this shop uses in this
        program.
      </p>
    </section>
  );
}

function Till({ t, onLeave }) {
  const [amount, setAmount] = useState(""),
    [bill, setBill] = useState(t.bill || null),
    [busy, setBusy] = useState(""),
    [msg, setMsg] = useState(null),
    [scanning, setScanning] = useState(false),
    [paid, setPaid] = useState(null),
    [list, setList] = useState(null);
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
    refresh();
  }, []);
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
      setPaid((now) => ({ ...now, amount: got, reference: bill.reference }));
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
  async function charge(e) {
    e.preventDefault();
    setMsg(null);
    let next;
    try {
      next = newBill(t, amount);
    } catch (e) {
      return setMsg({ kind: "blocked", text: e.message });
    }
    await keep(next);
    setBusy("Getting a till code");
    try {
      const code = await postBill(t, next, setBusy);
      if (current.current?.reference === next.reference)
        await keep({ ...next, code });
    } catch (e) {
      // The QR code already works. Only typing the digits needs the ledger.
      setMsg({ kind: "blocked", text: "No till code: " + e.message });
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
          setPaid((now) => ({
            ...now,
            amount: value,
            reference: bill.reference,
            left: rest,
          }));
          setScanning(false);
          keep(null);
        }}
      />
    );
  if (paid)
    return (
      <div className="household">
        <section className="panel paid settled" role="status">
          <span>
            <Check size={34} />
          </span>
          <h1>{cash(paid.amount, t.asset)}</h1>
          <p>settled on Stellar</p>
          <div className="row">
            <span>Paid to</span>
            <b>{t.name}</b>
          </div>
          <div className="row">
            <span>Bill</span>
            <b>{String(paid.reference).slice(-4)}</b>
          </div>
          {paid.left !== undefined && (
            <div className="row">
              <span>Left on the card</span>
              <b>{cash(paid.left, t.asset)}</b>
            </div>
          )}
          <div className="row">
            <span>Receipt</span>
            {proof ? (
              <Link href={tx(proof.hash)}>Ledger {proof.ledger}</Link>
            ) : (
              <span className="note">Looking it up…</span>
            )}
          </div>
          <button
            className="primary wide"
            onClick={() => {
              setPaid(null);
              setAmount("");
            }}
          >
            Next customer <ArrowRight size={18} />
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
              <Qr text={billLink(bill)} label="QR code of this bill" />
              <div className="tillcode">
                <small>Or type this code in the voucher</small>
                <strong aria-label="Till code">
                  {bill.code ? (
                    bill.code.slice(0, 3) + " " + bill.code.slice(3)
                  ) : (
                    <i>··· ···</i>
                  )}
                </strong>
              </div>
              <p className="waiting" role="status">
                <i /> Waiting for the customer · {left}
              </p>
              <button
                className="outline wide"
                onClick={() => setScanning(true)}
              >
                <QrCode size={18} /> Scan printed card
              </button>
              {t.demo && (
                <a
                  className="plain demo"
                  href={t.demo}
                  target="_blank"
                  rel="noreferrer"
                >
                  Open the demo customer’s voucher
                </a>
              )}
            </>
          ) : (
            <p role="alert">This bill has expired. Nothing was charged.</p>
          )}
          <button
            className="plain restart"
            onClick={() => {
              keep(null);
              setMsg(null);
            }}
          >
            {left ? "Cancel this bill" : "Write a new bill"}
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
        <h1>Enter the bill.</h1>
        <p>
          For vouchers of “{t.programName}”. The customer approves the exact
          amount.
        </p>
        {t.active ? (
          <form onSubmit={charge}>
            <label htmlFor="charge">Amount</label>
            <div className="amount big">
              {t.asset === "USDC" && "$"}
              <input
                id="charge"
                value={amount}
                inputMode="decimal"
                autoComplete="off"
                placeholder={t.asset === "USDC" ? "12.50" : "20"}
                onChange={(e) => setAmount(e.target.value.trim())}
              />
              {t.asset}
            </div>
            <button className="primary wide" disabled={!!busy || !amount}>
              Charge voucher <ArrowRight size={18} />
            </button>
          </form>
        ) : (
          <p role="alert">
            Guardians have stopped payments to this shop. Contact the agency.
          </p>
        )}
        <Notice busy={busy} msg={msg} />
        <button className="plain restart" onClick={onLeave}>
          Use a different shop
        </button>
      </section>
      <Takings t={t} list={list} />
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
        <h2>Opening the till</h2>
        <p role="status">Reading the shop from Stellar Testnet…</p>
      </section>
    );
  return <Setup start={Number(program) || 0} error={error} onOpen={open} />;
}
