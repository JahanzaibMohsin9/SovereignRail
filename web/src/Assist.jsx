import React, { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Camera,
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
  merchants,
  openCard,
  spendCard,
  stroops,
} from "./ledger";
import { claimLink, readClaim } from "./roster";
import {
  Checkout,
  Notice,
  Qr,
  Stages,
  Ticket,
  cash,
  confirmed,
  createStages,
  explain,
  policy,
  sentence,
} from "./ui";

const problems = {
  cancelled: [
    "This card was cancelled.",
    "It was reported lost, so it cannot be used. Do not take payment from it. The household needs their new card.",
  ],
  elsewhere: [
    "This voucher moved to a phone.",
    "The household claimed it on their own phone, so they need to pay from there.",
  ],
  paused: [
    "Claims are paused.",
    "The agency has paused this program. The card still works later.",
  ],
  closed: [
    "Claims have closed.",
    "This card was never used and its claim period has ended. Contact the agency.",
  ],
  empty: [
    "This pool is empty.",
    "Every funded voucher has been claimed. Contact the agency.",
  ],
};
const setup = [
  ["Funding a separate", "Prepare the voucher"],
  ["Deploying", "Open the card’s account"],
  ["Proving", "Prove the card is on the list"],
  ["Verifying", "Claim on Stellar"],
  ["Paying", "Pay the shop"],
];
const shopKey = "assist-shop";

/** Reads QR codes from the camera. Frames are never stored or sent. */
function Scanner({ onRead }) {
  const video = useRef(),
    [state, setState] = useState("starting");
  useEffect(() => {
    let stream,
      timer,
      active = true;
    (async () => {
      const [{ default: jsQR }, media] = await Promise.all([
        import("jsqr"),
        navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: "environment",
            width: { ideal: 1280 },
            height: { ideal: 960 },
          },
        }),
      ]);
      stream = media;
      if (!active) return stream.getTracks().forEach((t) => t.stop());
      const el = video.current;
      el.srcObject = stream;
      await el.play();
      setState("ready");
      const canvas = document.createElement("canvas");
      const context = canvas.getContext("2d", { willReadFrequently: true });
      const look = () => {
        if (!active) return;
        const side = Math.min(el.videoWidth, el.videoHeight);
        if (side) {
          canvas.width = canvas.height = side;
          context.drawImage(
            el,
            (el.videoWidth - side) / 2,
            (el.videoHeight - side) / 2,
            side,
            side,
            0,
            0,
            side,
            side,
          );
          const image = context.getImageData(0, 0, side, side);
          const code = jsQR(image.data, side, side, {
            inversionAttempts: "dontInvert",
          });
          if (code?.data && onRead(code.data)) return;
        }
        timer = setTimeout(look, 180);
      };
      look();
    })().catch((e) => {
      if (active) setState(e.name === "NotAllowedError" ? "denied" : "missing");
    });
    return () => {
      active = false;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);
  return (
    <div className="scanner">
      <video ref={video} muted playsInline aria-label="Camera view" />
      {state === "ready" ? (
        <i aria-hidden="true" />
      ) : (
        <p role="status">
          {state === "starting"
            ? "Starting the camera…"
            : state === "denied"
              ? "Camera access is off. Allow it in your browser settings, or paste the card’s link below."
              : "No camera found. Paste the card’s link below."}
        </p>
      )}
    </div>
  );
}

/** Visitors have no printed card, so this makes a real one on Testnet. */
function TryIt({ onCard }) {
  const [card, setCard] = useState(null),
    [busy, setBusy] = useState(""),
    [msg, setMsg] = useState(null);
  async function make() {
    setMsg(null);
    setBusy("Committing");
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
        <QrCode size={18} /> No card? Try a demo card
      </h3>
      {card ? (
        <>
          <p className="note">
            Use the card here, or open this page on a phone and scan the code
            with its camera.
          </p>
          <Qr text={claimLink(card)} label="QR code of the demo card" />
          <button className="primary wide" onClick={() => onCard(card)}>
            Use this card here <ArrowRight size={18} />
          </button>
        </>
      ) : busy ? (
        <Stages list={createStages("XLM")} busy={busy} />
      ) : (
        <>
          <p className="note">
            This creates a small test program and one card worth 50 test XLM. It
            takes about half a minute the first time.
          </p>
          <button className="outline" onClick={make}>
            Make a demo card
          </button>
        </>
      )}
      <Notice msg={msg} />
    </section>
  );
}

function Scan({ onCard }) {
  const [scanning, setScanning] = useState(false),
    [text, setText] = useState(""),
    [error, setError] = useState("");
  function read(value) {
    try {
      onCard(readClaim(value.slice(value.indexOf("#"))));
      return true;
    } catch (e) {
      setError(
        value.includes("#")
          ? e.message
          : "That is not a claim card. Scan the QR code on the card.",
      );
      return false;
    }
  }
  return (
    <div className="household">
      <section className="panel">
        <div className="eyebrow">
          <Store size={16} /> ASSISTED CHECKOUT
        </div>
        <h1>Scan a claim card.</h1>
        <p>
          For staff and shops helping someone without a smartphone. The
          household needs only their printed card.
        </p>
        {scanning ? (
          <Scanner onRead={read} />
        ) : (
          <button className="primary wide" onClick={() => setScanning(true)}>
            <Camera size={18} /> Scan QR code with camera
          </button>
        )}
        {error && <p role="alert">{error}</p>}
        <form
          className="field paste"
          onSubmit={(e) => {
            e.preventDefault();
            read(text.trim());
          }}
        >
          <label htmlFor="link">Or paste the card’s link</label>
          <div>
            <input
              id="link"
              value={text}
              autoComplete="off"
              onChange={(e) => setText(e.target.value)}
            />
            <button className="outline" disabled={!text.trim()}>
              Open
            </button>
          </div>
        </form>
      </section>
      <section className="panel context">
        <h3>
          <ShieldCheck size={18} /> Keep it fair
        </h3>
        <ul className="rules">
          <li>Serve the household while they are with you.</li>
          <li>Show them the amount before you pay.</li>
          <li>Give the card back. It holds any money left on it.</li>
        </ul>
        <p className="note">
          A scanned card can be copied, like a gift card. Agencies should only
          give this page to staff and shops they trust.
        </p>
      </section>
      <TryIt onCard={onCard} />
    </div>
  );
}

function Pay({ card, onNext }) {
  const [found, setFound] = useState(),
    [error, setError] = useState(""),
    [shop, setShop] = useState(0),
    [amount, setAmount] = useState(""),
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
    open()
      .then(({ s }) => {
        const usual = Number(localStorage.getItem(shopKey));
        const covered = (i) => merchants[i]?.category & s.allowed;
        setFresh(!s.claimed);
        setShop(
          covered(usual)
            ? usual
            : Math.max(
                0,
                merchants.findIndex((_, i) => covered(i)),
              ),
        );
      })
      .catch((e) => setError(e.message));
  }, []);
  if (error)
    return (
      <section className="household panel stop">
        <TicketX size={30} />
        <h1>We can’t open this card.</h1>
        <p role="alert">{error}</p>
        <button className="outline" onClick={onNext}>
          Scan again
        </button>
      </section>
    );
  if (!found)
    return (
      <section className="household panel stop">
        <LoaderCircle size={30} className="spin" />
        <h2>Checking the card</h2>
        <p role="status">Reading its balance from Stellar Testnet…</p>
      </section>
    );
  const { s, problem, left } = found;
  const purpose = sentence(policy(s.allowed));
  async function pay() {
    setMsg(null);
    if (!s.pending) {
      try {
        if (Number(stroops(amount)) > Math.round(left * 1e7))
          throw Error(`Only ${cash(left, s.asset)} is left on this card.`);
        if (!(merchants[shop].category & s.allowed))
          throw Error(`This card covers ${purpose.toLowerCase()} only.`);
      } catch (e) {
        return setMsg({ kind: "blocked", text: e.message });
      }
    }
    setBusy(s.claimed ? "Paying the shop" : setup[0][0]);
    try {
      await spendCard(s, merchants[shop].address, amount, setBusy);
      localStorage.setItem(shopKey, shop);
      setMsg(confirmed(s.log.at(-1)));
      await forgetCard(s);
      const next = await open().catch(() => ({
        ...found,
        left: left - Number(amount),
      }));
      setPaid({ amount, shop: merchants[shop].name, left: next.left });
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
          <h1>{cash(paid.amount, s.asset)} paid</h1>
          <p>to {paid.shop}</p>
          <div className="row">
            <span>Left on this card</span>
            <b>{cash(paid.left, s.asset)}</b>
          </div>
          <Notice msg={msg} />
          <p className="note">
            {paid.left > 0
              ? "Give the card back. It can be scanned again to spend the rest."
              : "This card is now empty."}{" "}
            This phone has forgotten it.
          </p>
          <button className="primary wide" onClick={onNext}>
            <QrCode size={18} /> Next card
          </button>
        </section>
      </div>
    );
  const empty = !problem && left === 0;
  return (
    <div className="household">
      <Ticket
        title={s.name.toUpperCase()}
        status={problem ? "Unavailable" : empty ? "Used" : "Card valid"}
        amount={left}
        asset={s.asset}
        caption="Can be spent on"
        purpose={purpose}
      />
      <section className="panel">
        {problem || empty ? (
          <>
            <h1>{problem ? problems[problem][0] : "This card is empty."}</h1>
            <p>
              {problem
                ? problems[problem][1]
                : "The whole voucher has been spent."}
            </p>
            <button className="primary wide" onClick={onNext}>
              <QrCode size={18} /> Next card
            </button>
          </>
        ) : (
          <>
            <h1>Take payment.</h1>
            {busy && fresh ? (
              <Stages list={setup} busy={busy} />
            ) : (
              <>
                <fieldset disabled={!!busy || !!s.pending}>
                  <Checkout
                    allowed={s.allowed}
                    coveredOnly
                    shop={shop}
                    onShop={(i) => {
                      setShop(i);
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
                  <label className="agree">
                    <input
                      type="checkbox"
                      checked={agreed}
                      onChange={(e) => setAgreed(e.target.checked)}
                    />
                    The household is here and agrees to this amount
                  </label>
                </fieldset>
                <button
                  className="primary wide"
                  disabled={!!busy || !agreed || !amount}
                  onClick={pay}
                >
                  {s.pending
                    ? "Check payment"
                    : `Pay ${cash(amount || "0", s.asset)}`}
                  <ArrowRight size={18} />
                </button>
                {!busy && !s.pending && (
                  <button className="plain restart" onClick={onNext}>
                    Cancel and scan another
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

export default function Assist() {
  const [card, setCard] = useState(() => {
    try {
      return location.hash ? readClaim(location.hash) : null;
    } catch {
      return null;
    }
  });
  // The card's key should not stay in this phone's address bar or history.
  useEffect(() => {
    window.history.replaceState(null, "", "/?assist");
  }, []);
  return card ? (
    <Pay card={card} onNext={() => setCard(null)} />
  ) : (
    <Scan onCard={setCard} />
  );
}
