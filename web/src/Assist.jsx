import React, { useEffect, useState } from "react";
import {
  ArrowRight,
  Check,
  LoaderCircle,
  QrCode,
  ShieldCheck,
  Store,
  TicketX,
} from "lucide-react";
import {
  demoCard,
  forgetCard,
  getShops,
  openCard,
  spendCard,
  stroops,
} from "./ledger";
import { claimLink, readClaim } from "./roster";
import { ReadCode } from "./Scanner";
import { phrase, say } from "./i18n";
import {
  Bill,
  Checkout,
  Notice,
  Qr,
  Stages,
  Ticket,
  cash,
  confirmed,
  createStages,
  explain,
  openShops,
  policy,
  sentence,
  shopName,
} from "./ui";

const problems = {
  cancelled: [
    phrase("This card was cancelled."),
    phrase(
      "It was reported lost, so it cannot be used. Do not take payment from it. The household needs their new card.",
    ),
  ],
  elsewhere: [
    phrase("This voucher moved to a phone."),
    phrase(
      "The household claimed it on their own phone, so they need to pay from there.",
    ),
  ],
  paused: [
    phrase("Claims are paused."),
    phrase("The agency has paused this program. The card still works later."),
  ],
  closed: [
    phrase("Claims have closed."),
    phrase(
      "This card was never used and its claim period has ended. Contact the agency.",
    ),
  ],
  empty: [
    phrase("This pool is empty."),
    phrase("Every funded voucher has been claimed. Contact the agency."),
  ],
};
const setup = [
  ["Funding a separate", phrase("Prepare the voucher")],
  ["Deploying", phrase("Open the card’s account")],
  ["Proving", phrase("Prove the card is on the list")],
  ["Verifying", phrase("Claim on Stellar")],
  ["Paying", phrase("Pay the shop")],
];
const shopKey = "assist-shop";

/** Visitors have no printed card, so this makes a real one on Testnet. */
function TryIt({ onCard }) {
  const [card, setCard] = useState(null),
    [busy, setBusy] = useState(""),
    [msg, setMsg] = useState(null);
  async function make() {
    setMsg(null);
    setBusy(phrase("Committing"));
    try {
      setCard(await demoCard(setBusy));
    } catch (e) {
      setMsg(explain(e));
    } finally {
      setBusy("");
    }
  }
  return (
    <section className="panel context tryit">
      <h3>
        <QrCode size={18} /> {say("No card? Try a demo card")}
      </h3>
      {card ? (
        <>
          <p className="note">
            {say(
              "Use the card here, or open this page on a phone and scan the code with its camera.",
            )}
          </p>
          <Qr text={claimLink(card)} label={say("QR code of the demo card")} />
          <button className="primary wide" onClick={() => onCard(card)}>
            {say("Use this card here")} <ArrowRight size={18} />
          </button>
        </>
      ) : busy ? (
        <Stages list={createStages("XLM")} busy={busy} />
      ) : (
        <>
          <p className="note">
            {say(
              "This creates a small test program and one card worth 50 test XLM. It takes about half a minute the first time.",
            )}
          </p>
          <button className="outline" onClick={make}>
            {say("Make a demo card")}
          </button>
        </>
      )}
      <Notice msg={msg} />
    </section>
  );
}

function Scan({ onCard, bill, onCancel }) {
  const [error, setError] = useState("");
  function read(value) {
    try {
      const card = readClaim(value.slice(value.indexOf("#")));
      if (!card.seed)
        throw Error(
          say(
            "This household holds its own secret, so it pays from its own phone.",
          ),
        );
      if (bill && card.program !== bill.program)
        throw Error(say("This card belongs to a different program."));
      onCard(card);
      return true;
    } catch (e) {
      setError(
        value.includes("#")
          ? say(e.message)
          : say("That is not a claim card. Scan the QR code on the card."),
      );
      return false;
    }
  }
  return (
    <div className="household">
      <section className="panel">
        <div className="eyebrow">
          <Store size={16} /> {say("ASSISTED CHECKOUT")}
        </div>
        <h1>{say("Scan a claim card.")}</h1>
        <p>
          {say(
            "For staff and shops helping someone without a smartphone. The household needs only their printed card.",
          )}
        </p>
        {bill && <Bill bill={bill} asset={bill.asset} />}
        <ReadCode
          button={say("Scan QR code with camera")}
          label={say("Or paste the card’s link")}
          onRead={read}
        />
        {error && <p role="alert">{error}</p>}
        {bill && (
          <button className="plain restart" onClick={onCancel}>
            {say("Back to the till")}
          </button>
        )}
      </section>
      <section className="panel context">
        <h3>
          <ShieldCheck size={18} /> {say("Keep it fair")}
        </h3>
        <ul className="rules">
          <li>{say("Serve the household while they are with you.")}</li>
          <li>{say("Show them the amount before you pay.")}</li>
          <li>{say("Give the card back. It holds any money left on it.")}</li>
        </ul>
        <p className="note">
          {say(
            "A scanned card can be copied, like a gift card. Agencies should only give this page to staff and shops they trust.",
          )}
        </p>
      </section>
      {!bill && <TryIt onCard={onCard} />}
    </div>
  );
}

function Pay({ card, bill, onPaid, onNext }) {
  const [found, setFound] = useState(),
    [error, setError] = useState(""),
    [shops, setShops] = useState([]),
    [shop, setShop] = useState(bill?.shop),
    [amount, setAmount] = useState(bill ? String(bill.amount) : ""),
    [agreed, setAgreed] = useState(false),
    [busy, setBusy] = useState(""),
    [msg, setMsg] = useState(null),
    [paid, setPaid] = useState(null),
    [fresh, setFresh] = useState(true);
  async function open() {
    const card_ = await openCard(card);
    setFound(card_);
    return card_;
  }
  useEffect(() => {
    Promise.all([getShops(card.program), open()])
      .then(([list, { s }]) => {
        const usual = localStorage.getItem(shopKey);
        const covered = openShops(s.allowed, list);
        setShops(list);
        setFresh(!s.claimed);
        if (!bill)
          setShop(
            (covered.find((m) => m.address === usual) || covered[0])?.address,
          );
      })
      .catch((e) => setError(e.message));
  }, []);
  if (error)
    return (
      <section className="household panel stop">
        <TicketX size={30} />
        <h1>{say("We can’t open this card.")}</h1>
        <p role="alert">{say(error)}</p>
        <button className="outline" onClick={onNext}>
          {say("Scan again")}
        </button>
      </section>
    );
  if (!found)
    return (
      <section className="household panel stop">
        <LoaderCircle size={30} className="spin" />
        <h2>{say("Checking the card")}</h2>
        <p role="status">{say("Reading its balance from Stellar Testnet…")}</p>
      </section>
    );
  const { s, problem, left } = found;
  const purpose = sentence(policy(s.allowed));
  async function pay() {
    setMsg(null);
    if (!s.pending) {
      try {
        if (Number(stroops(amount)) > Math.round(left * 1e7))
          throw Error(
            say("Only {amount} is left on this card.", {
              amount: cash(left, s.asset),
            }),
          );
      } catch (e) {
        return setMsg({ kind: "blocked", text: e.message });
      }
    }
    setBusy(s.claimed ? phrase("Paying the shop") : setup[0][0]);
    try {
      await spendCard(s, shop, amount, setBusy, bill?.reference);
      localStorage.setItem(shopKey, shop);
      setMsg(confirmed(s.log.at(-1)));
      await forgetCard(s);
      const next = await open().catch(() => ({
        ...found,
        left: left - Number(amount),
      }));
      if (bill) onPaid(next.left);
      else setPaid({ amount, shop: shopName(shop, shops), left: next.left });
    } catch (e) {
      setMsg(explain(e));
    } finally {
      setBusy("");
    }
  }
  if (paid)
    return (
      <div className="household">
        <section className="panel paid">
          <span>
            <Check size={30} />
          </span>
          <h1>
            {say("{amount} paid", { amount: cash(paid.amount, s.asset) })}
          </h1>
          <p>{say("to {shop}", { shop: paid.shop })}</p>
          <div className="row">
            <span>{say("Left on this card")}</span>
            <b>{cash(paid.left, s.asset)}</b>
          </div>
          <Notice msg={msg} />
          <p className="note">
            {paid.left > 0
              ? say(
                  "Give the card back. It can be scanned again to spend the rest.",
                )
              : say("This card is now empty.")}{" "}
            {say("This phone has forgotten it.")}
          </p>
          <button className="primary wide" onClick={onNext}>
            <QrCode size={18} /> {say("Next card")}
          </button>
        </section>
      </div>
    );
  const empty = !problem && left === 0;
  return (
    <div className="household">
      <Ticket
        title={s.name.toUpperCase()}
        status={
          problem ? say("Unavailable") : empty ? say("Used") : say("Card valid")
        }
        amount={left}
        asset={s.asset}
        caption={say("Can be spent on")}
        purpose={purpose}
      />
      <section className="panel">
        {problem || empty ? (
          <>
            <h1>
              {problem ? say(problems[problem][0]) : say("This card is empty.")}
            </h1>
            <p>
              {problem
                ? say(problems[problem][1])
                : say("The whole voucher has been spent.")}
            </p>
            <button className="primary wide" onClick={onNext}>
              <QrCode size={18} /> {say("Next card")}
            </button>
          </>
        ) : (
          <>
            <h1>{say("Take payment.")}</h1>
            {busy && fresh ? (
              <Stages list={setup} busy={busy} />
            ) : (
              <>
                <fieldset disabled={!!busy || !!s.pending}>
                  {bill ? (
                    <Bill bill={bill} asset={s.asset} />
                  ) : (
                    <Checkout
                      allowed={s.allowed}
                      shops={shops}
                      coveredOnly
                      shop={shop}
                      onShop={(next) => {
                        setShop(next);
                        setMsg(null);
                      }}
                      amount={amount}
                      onAmount={(v) => {
                        setAmount(v);
                        setAgreed(false);
                        setMsg(null);
                      }}
                      asset={s.asset}
                    />
                  )}
                  <label className="agree">
                    <input
                      type="checkbox"
                      checked={agreed}
                      onChange={(e) => setAgreed(e.target.checked)}
                    />
                    {say("The household is here and agrees to this amount")}
                  </label>
                </fieldset>
                <button
                  className="primary wide"
                  disabled={!!busy || !agreed || !amount}
                  onClick={pay}
                >
                  {s.pending
                    ? say("Check payment")
                    : say("Pay {amount}", {
                        amount: cash(amount || "0", s.asset),
                      })}{" "}
                  <ArrowRight size={18} />
                </button>
                {!busy && !s.pending && (
                  <button className="plain restart" onClick={onNext}>
                    {say("Cancel and scan another")}
                  </button>
                )}
              </>
            )}
          </>
        )}
        <Notice busy={fresh ? "" : busy} msg={busy ? null : msg} />
      </section>
    </div>
  );
}

/** With a bill, this is the till's second half: the shop and amount are set. */
export default function Assist({ bill, onPaid, onCancel }) {
  const [card, setCard] = useState(() => {
    try {
      const found = !bill && location.hash ? readClaim(location.hash) : null;
      return found?.seed ? found : null;
    } catch {
      return null;
    }
  });
  // The card's key should not stay in this phone's address bar or history.
  useEffect(() => {
    if (!bill) window.history.replaceState(null, "", "/?assist");
  }, []);
  return card ? (
    <Pay card={card} bill={bill} onPaid={onPaid} onNext={() => setCard(null)} />
  ) : (
    <Scan onCard={setCard} bill={bill} onCancel={onCancel} />
  );
}
