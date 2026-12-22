import React, { useState } from "react";
import { FlaskConical, Wallet as WalletIcon } from "lucide-react";
import { net } from "./ledger";
import { VARIAL, connect } from "./varial";
import { phrase, say } from "./i18n";
import { Link, short } from "./ui";

/**
 * Which account to use: a test account that this browser makes, or the visitor's
 * own Varial wallet. `value` is the wallet's address, or null.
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
          {value ? say("Varial wallet") : say("Connect Varial")}
        </button>
      </div>
      {(state.busy || state.error || value) && (
        <p className="note" role="status">
          {state.busy ? (
            say(phrase("Looking for Varial…"))
          ) : state.error ? (
            <>
              {say(state.error)}{" "}
              {state.missing && (
                <Link href={VARIAL}>{say("What is Varial?")}</Link>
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
