import React, { useEffect, useState } from "react";
import { HandCoins, Undo2 } from "lucide-react";
import { poolAddress, stroops } from "./ledger";
import { give, giveBack, restoreDonor } from "./cofunding";
import { AccountChoice } from "./Wallet";
import {
  AmountField,
  CopyButton,
  Explain,
  Notice,
  Qr,
  cash,
  confirmed,
  explain,
  plural,
  short,
  useCountdown,
} from "./ui";

// What a new test account can afford, once some is kept for fees.
const ceiling = { USDC: 4000, XLM: 9000 };
const round = (n) => Math.round(n * 1e7) / 1e7;
const steps = [
  ["Funding a separate", "Opening a test account for you"],
  ["Exchanging", "Getting test USDC"],
  ["Funding the dedicated", "Adding your gift to the pool"],
  ["Returning", "Returning each donor’s share"],
];
const step = (text) => steps.find(([k]) => text.startsWith(k))?.[1] || text;

/** How many vouchers the pool can pay for, and how many are taken. */
function Capacity({ data, open }) {
  // Money that went back to donors no longer pays for vouchers.
  const all = Number(open ? data.capacity : data.vouchers),
    used = Number(data.claims);
  return (
    <div className="capacity">
      <div className="between">
        <b>
          {all === used
            ? "Every funded voucher was claimed"
            : plural(all - used, "voucher") +
              (open ? " still to claim" : " nobody claimed")}
        </b>
        <span className="note">
          {used.toLocaleString("en-US")} of {all.toLocaleString("en-US")}{" "}
          claimed
        </span>
      </div>
      <div
        className="filled"
        role="meter"
        aria-label="Vouchers claimed"
        aria-valuemin={0}
        aria-valuemax={all}
        aria-valuenow={used}
      >
        <i style={{ width: (all ? (used / all) * 100 : 0) + "%" }} />
      </div>
    </div>
  );
}

function Pool({ program }) {
  const target = poolAddress(program);
  return (
    <div className="pool">
      <Qr
        text={location.origin + "/?fund=" + target}
        label="QR code of the pool’s funding page"
      />
      <div>
        <small>Pool address</small>
        <code title={target}>{short(target)}</code>
        <CopyButton
          className="outline"
          text={target}
          label="Copy pool address"
          done="Address copied"
        />
      </div>
    </div>
  );
}

/** Lets any donor add to a program, and get back what nobody claimed. */
export default function CoFund({ data, donors, onDone }) {
  const { asset, program } = data;
  const voucher = Number(data.voucher);
  const [amount, setAmount] = useState(String(voucher)),
    [mine, setMine] = useState(null),
    [wallet, setWallet] = useState(null),
    [busy, setBusy] = useState(""),
    [msg, setMsg] = useState(null);
  const left = useCountdown(data.expires);
  useEffect(() => {
    restoreDonor(program, wallet).then((s) => setMine(s || null));
  }, [program, wallet, donors]);
  const own = donors?.find((d) => d.donor === (wallet || mine?.source));
  const due = donors?.some((d) => d.share && !d.refunded);
  let value = 0;
  try {
    value = Number(stroops(amount)) / 1e7;
  } catch {
    /* An unfinished amount only disables the button. */
  }
  const tooMuch = value > ceiling[asset];
  const extra = Math.floor(
    round(((Number(data.funded) - Number(data.returned)) % voucher) + value) /
      voucher,
  );
  async function run(job) {
    setMsg(null);
    setBusy("Preparing");
    try {
      const s = await job((text) => setBusy(step(text)));
      setMsg(confirmed(s.log.at(-1)));
    } catch (e) {
      setMsg(explain(e));
    } finally {
      setBusy("");
      onDone();
    }
  }
  const choices = [1, 5, 10].filter((n) => n * voucher <= ceiling[asset]);
  return (
    <section className="panel cofund noprint" id="fund">
      <div>
        <h2>{left ? "Co-fund this relief pool" : "Claims have closed"}</h2>
        <Capacity data={data} open={!!left} />
        {left ? (
          <>
            <p>
              Each {cash(voucher, asset)} pays for one more voucher. Claims
              close in {left}, and what nobody claims goes back to every donor
              in proportion.
            </p>
            <div className="chips" role="group" aria-label="How much to give">
              {choices.map((n) => (
                <button
                  key={n}
                  disabled={!!busy}
                  aria-pressed={value === round(n * voucher)}
                  onClick={() => setAmount(String(round(n * voucher)))}
                >
                  {plural(n, "voucher")}
                </button>
              ))}
            </div>
            <AccountChoice
              label="Which account gives"
              value={wallet}
              disabled={!!busy}
              onChange={setWallet}
            />
            <div className="give">
              <AmountField
                asset={asset}
                aria-label="Amount to give"
                value={amount}
                disabled={!!busy}
                onChange={setAmount}
              />
              <button
                className="primary"
                disabled={!!busy || !value || tooMuch}
                onClick={() =>
                  run((update) =>
                    give({ program, asset, wallet }, amount, update),
                  )
                }
              >
                <HandCoins size={18} /> Give {cash(value, asset)}
              </button>
            </div>
            <p className="note" role={tooMuch ? "alert" : undefined}>
              {tooMuch
                ? `One gift can be up to ${cash(ceiling[asset], asset)}.`
                : !value
                  ? "Enter an amount to give."
                  : extra
                    ? `Enough for ${plural(extra, "more voucher")}. This is test money, from ${wallet ? "your wallet. Freighter asks you to approve it" : "an account made in this browser"}.`
                    : "Less than one voucher. Together with other gifts it still counts."}
            </p>
          </>
        ) : due ? (
          <>
            <p>
              Money that no household claimed belongs to its donors. Anyone can
              send it back, and the vault pays each donor their exact share.
            </p>
            <button
              className="primary"
              disabled={!!busy}
              onClick={() => run((update) => giveBack(program, update))}
            >
              <Undo2 size={18} /> Return the unclaimed money
            </button>
          </>
        ) : (
          donors && (
            <p>
              {Number(data.returned)
                ? `Every donor has their share back, ${cash(data.returned, asset)} in total.`
                : "Every voucher was claimed, so there is nothing to return."}
            </p>
          )
        )}
        <Notice busy={busy} msg={msg} />
        {own && !busy && (
          <p className="yours">
            You gave <b>{cash(own.given, asset)}</b>.{" "}
            {own.refunded
              ? `${cash(own.refunded, asset)} came back to you.`
              : left
                ? `${cash(own.share, asset)} would return if claims closed now.`
                : `${cash(own.share, asset)} is ready to return.`}
          </p>
        )}
      </div>
      {left && (
        <aside>
          <Pool program={program} />
          <Explain title="What is this address?">
            <p>
              It names one program inside the shared vault (CAP-84), so gifts to
              different programs never mix. The code opens this page on another
              device.
            </p>
            <p>
              <b>Give through this page.</b> A plain wallet transfer does not
              tell the vault who gave, so it would not be credited. For
              developers: call <code>fund_program_muxed</code>.
            </p>
          </Explain>
        </aside>
      )}
    </section>
  );
}
