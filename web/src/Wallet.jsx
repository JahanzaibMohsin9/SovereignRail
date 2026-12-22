import React, { useState } from "react";
import { FlaskConical, Wallet as WalletIcon } from "lucide-react";
import { net } from "./ledger";
import { FREIGHTER, connect } from "./freighter";
import { phrase, say } from "./i18n";
import { Link, short } from "./ui";

/**
 * Which account to use: a test account that this browser makes, or the visitor's
 * own Freighter wallet. `value` is the wallet's address, or null.
 */
export function AccountChoice({ value, onChange, disabled, label }) {
  const [state, setState] = useState({});
  async function open() {
    setState({ busy: true });
    try {
      onChange(await connect(net));
      setState({});
    } catch (e) {
      setState({ error: e.message, missing: e.missing });
    }
  }
  return (
    <div className="account">
      <div className="choice" role="group" aria-label={label}>
        <button
          type="button"
          aria-pressed={!value}
          disabled={disabled || state.busy}
          onClick={() => {
            setState({});
            onChange(null);
          }}
        >
          <FlaskConical size={16} /> {say("Test account")}
        </button>
        <button
          type="button"
          aria-pressed={!!value}
          disabled={disabled || state.busy}
          onClick={open}
        >
          <WalletIcon size={16} />{" "}
          {value ? say("Freighter wallet") : say("Connect Freighter")}
        </button>
      </div>
      {(state.busy || state.error || value) && (
        <p className="note" role="status">
          {state.busy ? (
            say(phrase("Looking for Freighter…"))
          ) : state.error ? (
            <>
              {say(state.error)}{" "}
              {state.missing && (
                <Link href={FREIGHTER}>{say("What is Freighter?")}</Link>
              )}
            </>
          ) : (
            <>
              {say("Connected:")}{" "}
              <code dir="ltr" title={value}>
                {short(value)}
              </code>
            </>
          )}
        </p>
      )}
    </div>
  );
}
