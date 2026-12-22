// An optional wallet. The demo never needs one, so the library loads only when
// somebody asks for it, and the vault treats that account like any other.
import { TransactionBuilder } from "@stellar/stellar-sdk";
import { Buffer } from "buffer";
import { phrase } from "./i18n";

export const FREIGHTER = "https://www.freighter.app";
const library = () => import("@stellar/freighter-api");

/** Ask Freighter for an address on Testnet. Nothing is signed here. */
export async function connect(network) {
  const { isConnected, requestAccess, getNetwork } = await library();
  if (!(await isConnected()).isConnected)
    throw Object.assign(
      Error(
        phrase(
          "Freighter is not installed in this browser. The test account works without it.",
        ),
      ),
      { missing: true },
    );
  const { address, error } = await requestAccess();
  if (error || !address)
    throw Error(phrase("Freighter did not share an address. Nothing changed."));
  const { networkPassphrase } = await getNetwork();
  if (networkPassphrase !== network)
    throw Error(
      phrase(
        "Freighter is on another network. Switch it to Testnet, then retry.",
      ),
    );
  return address;
}

/** The wallet has to return the transaction it was shown, signed and unchanged. */
export async function signWithWallet(tx, source, network) {
  const { signTransaction } = await library();
  const { signedTxXdr, error } = await signTransaction(tx.toXDR(), {
    networkPassphrase: network,
    address: source,
  });
  if (error || !signedTxXdr)
    throw Error(phrase("Freighter did not sign. No funds moved."));
  const signed = TransactionBuilder.fromXDR(signedTxXdr, network);
  const same = Buffer.from(signed.hash()).equals(Buffer.from(tx.hash()));
  if (!same || !signed.signatures.length)
    throw Error(
      phrase("Freighter signed something else, so nothing was sent."),
    );
  return signed;
}
