import React, { useEffect, useState } from "react";
import { Plus, Store } from "lucide-react";
import { canReceive, getShops, newShopAccount } from "./ledger";
import { readShop } from "./packet";
import { AccountChoice } from "./Wallet";
import {
  Dialog,
  Notice,
  ShopLabel,
  cash,
  explain,
  kindChoices,
  plural,
} from "./ui";

/** Every shop this program can pay, straight from the vault. */
export function Shops({
  s,
  version,
  closed,
  waiting,
  onAdd,
  onTill,
  onAction,
}) {
  const [shops, setShops] = useState();
  useEffect(() => {
    let active = true;
    getShops(s.program)
      .then((list) => active && setShops(list))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [s.program, version]);
  return (
    <section className="panel shopsbox" aria-label="Approved shops">
      <div className="between top">
        <div>
          <h3>
            <Store size={18} /> Approved shops
          </h3>
          <p className="note">
            Vouchers can only pay these. Adding or stopping one takes two
            guardians.
          </p>
        </div>
        <button className="outline" disabled={waiting} onClick={onAdd}>
          <Plus size={16} /> Register a local shop
        </button>
      </div>
      {!shops ? (
        <p className="note" role="status">
          Reading Stellar Testnet…
        </p>
      ) : (
        <div className="shoplist">
          {shops.map((m) => (
            <div key={m.address} className={m.active ? "" : "off"}>
              <span className="kind">
                <ShopLabel shop={{ ...m, local: false }} />
              </span>
              <div>
                <b>
                  {m.name}
                  {m.local && m.active && <em>Added by guardians</em>}
                  {!m.active && <em>Stopped</em>}
                </b>
                <small>
                  {m.payments
                    ? `${cash(m.settled, s.asset)} in ${plural(m.payments, "payment")}`
                    : "Not paid yet"}
                </small>
              </div>
              {m.active && (
                <button
                  className="outline"
                  aria-label={"Open till for " + m.name}
                  onClick={() => onTill(m.address)}
                >
                  Open till
                </button>
              )}
              {!closed && (
                <button
                  className="plain"
                  disabled={waiting}
                  aria-label={(m.active ? "Stop " : "Approve ") + m.name}
                  onClick={() =>
                    onAction({
                      address: m.address,
                      name: m.name,
                      category: m.category,
                      active: !m.active,
                    })
                  }
                >
                  {m.active ? "Stop" : "Approve"}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

/** Name a shop and give it an account. Guardians approve it in the next step. */
export function RegisterShop({ s, onClose, onReady }) {
  const choices = kindChoices(s.allowed);
  const [name, setName] = useState(""),
    [category, setCategory] = useState(choices[0][0]),
    [sent, setSent] = useState(false),
    [details, setDetails] = useState(""),
    [wallet, setWallet] = useState(null),
    [busy, setBusy] = useState(""),
    [msg, setMsg] = useState(null);
  async function next(e) {
    e.preventDefault();
    setMsg(null);
    setBusy(sent ? "Checking the shop’s account" : "Opening a test account");
    try {
      let shop;
      if (sent) {
        shop = readShop(details);
        if (!(shop.category & s.allowed))
          throw Error("That shop sells something this program does not cover.");
        if (!(await canReceive(shop.address, s.asset)))
          throw Error(`That account cannot receive ${s.asset} yet.`);
      } else {
        const { source } = await newShopAccount(s.asset, setBusy, wallet);
        shop = { name: name.trim(), category, address: source };
      }
      onReady({ ...shop, active: true });
    } catch (e) {
      setMsg(explain(e));
      setBusy("");
    }
  }
  return (
    <Dialog label="Register a local shop" onClose={onClose}>
      <span className="eyebrow">REGISTER A LOCAL SHOP</span>
      <h2>Which shop?</h2>
      <div className="choice" role="group" aria-label="Where its account is">
        <button aria-pressed={!sent} onClick={() => setSent(false)}>
          Set up here
        </button>
        <button aria-pressed={sent} onClick={() => setSent(true)}>
          It sent its details
        </button>
      </div>
      <form onSubmit={next}>
        {sent ? (
          <label className="field">
            <span>Shop details</span>
            <input
              value={details}
              autoComplete="off"
              placeholder="srs1.…"
              onChange={(e) => setDetails(e.target.value.trim())}
            />
          </label>
        ) : (
          <>
            <label className="field">
              <span>
                Shop name <small>Shown publicly</small>
              </span>
              <input
                value={name}
                maxLength={40}
                placeholder="Corner Bakery"
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <div className="field">
              <span id="kindof">It sells</span>
              <div className="chips" role="group" aria-labelledby="kindof">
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
              <span>Where its money arrives</span>
              <AccountChoice
                label="Where its money arrives"
                value={wallet}
                disabled={!!busy}
                onChange={setWallet}
              />
            </div>
          </>
        )}
        <Notice busy={busy} msg={msg} />
        <button
          className="primary wide"
          disabled={!!busy || !(sent ? details : name.trim())}
        >
          Continue to signatures
        </button>
      </form>
      <p className="note under">
        {sent
          ? "A shop creates these on its own till page, under “My shop is not listed”."
          : wallet
            ? "Payments go straight to this wallet. Nobody here holds its key."
            : "This opens a Stellar test account for the shop. A real shop would use its own."}
      </p>
    </Dialog>
  );
}
